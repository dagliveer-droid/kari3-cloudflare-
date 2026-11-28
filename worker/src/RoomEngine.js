import deckModule from "./game/deck.js";
import trickModule from "./game/trick.js";
import scoringModule from "./game/scoring.js";
import createGameConfig from "./game/config.js";
import { validateEventPayload } from "./validation.js";

const { dealCards, ALL_CARDS } = deckModule;
const { canPlayCard, resolveTrick } = trickModule;
const { trickPoints } = scoringModule;

export const DISCONNECT_GRACE_MS = 10 * 60_000;
export const GAMEOVER_CLEANUP_MS = 30 * 60_000;
export const WAITING_ABANDON_MS = 2 * 60 * 60_000;
export const VIEWING_DURATION_MS = 15_000;
export const MAX_WS_MESSAGE_BYTES = 16_384;
const MAX_PROCESSED_ACTIONS = 50;
const WS_RATE_LIMIT_MAX = 25;
const WS_RATE_LIMIT_WINDOW_MS = 5_000;

const REVISION_CHECKED_EVENTS = new Set([
  "place_bid",
  "pass_bid",
  "choose_trump",
  "choose_partners",
  "play_card",
]);

function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hashToken(token) {
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sanitizeName(name) {
  return typeof name === "string" ? name.trim().slice(0, 20) : "";
}

function createRoomState(roomCode, hostPlayerId, hostName, hostTokenHash, now) {
  return {
    schemaVersion: 1,
    revision: 1,
    roomCode,
    players: [hostPlayerId],
    hostId: hostPlayerId,
    names: { [hostPlayerId]: hostName || "Player 1" },
    tokenHashes: hostTokenHash ? { [hostPlayerId]: hostTokenHash } : {},
    hands: {},
    phase: "waiting",
    currentBidder: null,
    highestBid: 0,
    highestBidder: null,
    trump: null,
    partnerCardTracker: {},
    revealedPartnerCards: {},
    trick: [],
    leadSuit: null,
    leaderIndex: 0,
    scores: {},
    teamScores: { bidTeam: 0, oppTeam: 0 },
    bidTeam: [],
    revealedPartners: [],
    gameOver: false,
    gameResult: null,
    config: null,
    passedPlayers: [],
    disconnected: [],
    disconnectDeadlines: {},
    paused: false,
    pauseReason: null,
    viewingEndsAt: null,
    viewingRemainingMs: null,
    cleanupAt: null,
    waitingCleanupAt: now + WAITING_ABANDON_MS,
    processedActionIds: [],
  };
}

export class RoomEngine {
  constructor(storage, getWebSocketsFn, nowFn = () => Date.now()) {
    this.storage = storage;
    this.getWebSocketsFn = getWebSocketsFn;
    this.now = nowFn;
    this.room = null;
    this.wsRateWindows = new Map();
  }

  async getRoom() {
    if (!this.room) {
      this.room = (await this.storage.get("room")) || null;
    }
    return this.room;
  }

  async saveRoom() {
    if (!this.room) return;
    await this.storage.put("room", this.room);
    await this.syncAlarm();
  }

  async deleteRoom() {
    this.room = null;
    await this.storage.deleteAll();
  }

  async syncAlarm() {
    if (!this.room) {
      await this.storage.deleteAlarm();
      return;
    }

    const candidates = [];
    if (this.room.phase === "viewing" && !this.room.paused && this.room.viewingEndsAt) {
      candidates.push(this.room.viewingEndsAt);
    }
    if (this.room.disconnectDeadlines) {
      for (const ts of Object.values(this.room.disconnectDeadlines)) {
        if (typeof ts === "number") candidates.push(ts);
      }
    }
    if (this.room.phase === "gameover" && this.room.cleanupAt) {
      candidates.push(this.room.cleanupAt);
    }
    if (this.room.phase === "waiting" && this.room.waitingCleanupAt) {
      candidates.push(this.room.waitingCleanupAt);
    }

    if (candidates.length === 0) {
      await this.storage.deleteAlarm();
      return;
    }

    await this.storage.setAlarm(Math.min(...candidates));
  }

  getAttachment(ws) {
    return ws.deserializeAttachment() || { connId: null, playerId: null };
  }

  setAttachment(ws, patch) {
    const current = this.getAttachment(ws);
    ws.serializeAttachment({ ...current, ...patch });
  }

  sendToSocket(ws, event, data) {
    try {
      ws.send(JSON.stringify({ event, data }));
    } catch {
      // Ignore closed socket
    }
  }

  sendError(ws, message) {
    this.sendToSocket(ws, "game_error", { message });
  }

  getSocketsForPlayer(playerId) {
    return this.getWebSocketsFn().filter((ws) => this.getAttachment(ws).playerId === playerId);
  }

  broadcast(event, data) {
    const payload = JSON.stringify({ event, data });
    for (const ws of this.getWebSocketsFn()) {
      try {
        ws.send(payload);
      } catch {
        // Ignore closed socket
      }
    }
  }

  checkWsRateLimit(ws) {
    const connId = this.getAttachment(ws).connId || "default";
    const now = this.now();
    const cutoff = now - WS_RATE_LIMIT_WINDOW_MS;
    const timestamps = (this.wsRateWindows.get(connId) || []).filter((ts) => ts > cutoff);
    if (timestamps.length >= WS_RATE_LIMIT_MAX) {
      this.wsRateWindows.set(connId, timestamps);
      return false;
    }
    timestamps.push(now);
    this.wsRateWindows.set(connId, timestamps);
    return true;
  }

  recordActionId(room, actionId) {
    if (!actionId) return;
    if (!Array.isArray(room.processedActionIds)) {
      room.processedActionIds = [];
    }
    room.processedActionIds.push(actionId);
    if (room.processedActionIds.length > MAX_PROCESSED_ACTIONS) {
      room.processedActionIds = room.processedActionIds.slice(-MAX_PROCESSED_ACTIONS);
    }
  }

  ensureActiveHost(room) {
    if (!room) return;
    const disconnectedSet = new Set(room.disconnected);
    if (!room.hostId || !room.players.includes(room.hostId) || disconnectedSet.has(room.hostId)) {
      const activePlayer = room.players.find((id) => !disconnectedSet.has(id));
      if (activePlayer) {
        room.hostId = activePlayer;
      }
    }
  }

  getCurrentTurn(room) {
    if (room.players.length === 0) return null;
    return room.players[(room.leaderIndex + room.trick.length) % room.players.length];
  }

  buildRoomStatePayload(room) {
    this.ensureActiveHost(room);
    const disconnectedSet = new Set(room.disconnected);
    return {
      revision: room.revision || 0,
      players: room.players.map((id) => ({
        id,
        name: room.names[id],
        connected: !disconnectedSet.has(id),
      })),
      hostId: room.hostId,
      phase: room.phase,
      currentBidder: room.currentBidder,
      highestBid: room.highestBid,
      highestBidder: room.highestBidder,
      trump: room.trump,
      trick: room.trick,
      leadSuit: room.leadSuit,
      scores: room.scores,
      teamScores: room.teamScores,
      currentTurn: this.getCurrentTurn(room),
      revealedPartners: room.revealedPartners,
      bidTeam: room.bidTeam,
      partnerCardTracker: room.partnerCardTracker,
      revealedPartnerCards: room.revealedPartnerCards,
      gameOver: room.gameOver,
      gameResult: room.gameResult,
      config: room.config,
      paused: room.paused,
      pauseReason: room.pauseReason,
      viewingEndsAt: room.viewingEndsAt,
    };
  }

  broadcastRoomState(room) {
    this.broadcast("room_state", this.buildRoomStatePayload(room));
  }

  sendHands(room) {
    for (const playerId of room.players) {
      this.emitPrivateHand(room, playerId);
    }
  }

  emitPrivateHand(room, playerId) {
    const hand = room.hands[playerId] || [];
    for (const ws of this.getSocketsForPlayer(playerId)) {
      this.sendToSocket(ws, "your_hand", hand);
    }
  }

  updatePauseState(room) {
    if (room.phase === "waiting" || room.phase === "gameover") {
      room.paused = false;
      room.pauseReason = null;
      return;
    }

    if (room.disconnected.length === 0) {
      const wasPaused = room.paused;
      room.paused = false;
      room.pauseReason = null;
      if (wasPaused && room.phase === "viewing" && typeof room.viewingRemainingMs === "number") {
        room.viewingEndsAt = this.now() + Math.max(0, room.viewingRemainingMs);
        room.viewingRemainingMs = null;
      }
      return;
    }

    if (!room.paused && room.phase === "viewing" && room.viewingEndsAt) {
      room.viewingRemainingMs = Math.max(0, room.viewingEndsAt - this.now());
      room.viewingEndsAt = null;
    }

    room.paused = true;
    const names = room.disconnected.map((id) => room.names[id]).filter(Boolean);
    room.pauseReason = names.length > 0
      ? `Waiting for ${names.join(", ")} to reconnect`
      : "Waiting for players to reconnect";
  }

  recalculateTeamScores(room) {
    let bidTeam = 0;
    let oppTeam = 0;
    for (const playerId of room.players) {
      const pScore = room.scores[playerId] || 0;
      if (room.bidTeam.includes(playerId)) {
        bidTeam += pScore;
      } else {
        oppTeam += pScore;
      }
    }
    room.teamScores = { bidTeam, oppTeam };
  }

  revealUnplayedPartners(room) {
    if (!room.partnerCardTracker || !room.hands) return;
    for (const [card, tracker] of Object.entries(room.partnerCardTracker)) {
      if (tracker.revealed < tracker.needed) {
        for (const playerId of room.players) {
          const hand = room.hands[playerId] || [];
          if (hand.includes(card)) {
            if (!room.revealedPartners.includes(playerId)) {
              room.revealedPartners.push(playerId);
            }
            room.revealedPartnerCards[playerId] = card;
            if (!room.bidTeam.includes(playerId)) {
              room.bidTeam.push(playerId);
            }
          }
        }
      }
    }
  }

  buildGameOverResult(room, message, bidWon) {
    const oppTeam = room.players.filter((id) => !room.bidTeam.includes(id));
    return {
      bidTeam: room.bidTeam.map((id) => room.names[id]),
      oppTeam: oppTeam.map((id) => room.names[id]),
      bidAmount: room.highestBid,
      bidTeamScore: room.teamScores.bidTeam,
      oppTeamScore: room.teamScores.oppTeam,
      bidWon,
      message,
    };
  }

  resetToWaitingLobby(room) {
    room.hands = {};
    room.phase = "waiting";
    room.currentBidder = null;
    room.highestBid = 0;
    room.highestBidder = null;
    room.trump = null;
    room.partnerCardTracker = {};
    room.revealedPartnerCards = {};
    room.trick = [];
    room.leadSuit = null;
    room.leaderIndex = 0;
    room.scores = {};
    room.teamScores = { bidTeam: 0, oppTeam: 0 };
    room.bidTeam = [];
    room.revealedPartners = [];
    room.gameOver = false;
    room.gameResult = null;
    room.cleanupAt = null;
    room.config = null;
    room.passedPlayers = [];
    room.paused = false;
    room.pauseReason = null;
    room.viewingEndsAt = null;
    room.viewingRemainingMs = null;
    room.disconnectDeadlines = {};
    room.waitingCleanupAt = this.now() + WAITING_ABANDON_MS;
  }

  async endGame(room, messageOverride = null, bidWonOverride = null) {
    this.revealUnplayedPartners(room);
    this.recalculateTeamScores(room);

    room.phase = "gameover";
    room.gameOver = true;
    room.paused = false;
    room.pauseReason = null;
    room.viewingEndsAt = null;
    room.viewingRemainingMs = null;
    room.waitingCleanupAt = null;
    room.cleanupAt = this.now() + GAMEOVER_CLEANUP_MS;
    room.revision = (room.revision || 0) + 1;

    const bidWon = bidWonOverride ?? (room.teamScores.bidTeam >= room.highestBid);
    const message = messageOverride || (
      bidWon
        ? `Bid team won! Scored ${room.teamScores.bidTeam} vs bid of ${room.highestBid}`
        : `Bid team lost! Scored ${room.teamScores.bidTeam} but needed ${room.highestBid}`
    );

    room.gameResult = this.buildGameOverResult(room, message, bidWon);
    await this.saveRoom();
    this.broadcast("game_over", room.gameResult);
    this.broadcastRoomState(room);
  }

  async removeWaitingPlayer(room, playerId) {
    room.players = room.players.filter((id) => id !== playerId);
    delete room.names[playerId];
    delete room.tokenHashes[playerId];
    delete room.hands[playerId];
    delete room.scores[playerId];
    room.passedPlayers = room.passedPlayers.filter((id) => id !== playerId);
    room.disconnected = room.disconnected.filter((id) => id !== playerId);
    delete room.disconnectDeadlines[playerId];
    room.bidTeam = room.bidTeam.filter((id) => id !== playerId);
    room.revealedPartners = room.revealedPartners.filter((id) => id !== playerId);
    room.revision = (room.revision || 0) + 1;

    if (room.hostId === playerId) {
      room.hostId = room.players[0] || null;
    }

    if (room.players.length === 0) {
      await this.deleteRoom();
      return;
    }

    await this.saveRoom();
    this.broadcastRoomState(room);
  }

  validatePartnerCards(cards, room) {
    if (!Array.isArray(cards) || cards.length === 0) {
      return "Choose at least one partner card";
    }
    const seenCards = new Set();
    for (const entry of cards) {
      if (!entry || typeof entry !== "object" || typeof entry.card !== "string" || !Number.isInteger(entry.quantity)) {
        return "Invalid partner selection";
      }
      if (!ALL_CARDS.includes(entry.card)) {
        return `Card ${entry.card} is not valid in this game`;
      }
      if (entry.quantity < 1 || entry.quantity > room.config.decks) {
        return `Quantity for ${entry.card} must be 1-${room.config.decks}`;
      }
      if (seenCards.has(entry.card)) {
        return `Duplicate partner card: ${entry.card}`;
      }
      seenCards.add(entry.card);
    }

    const totalQty = cards.reduce((sum, entry) => sum + entry.quantity, 0);
    if (totalQty !== room.config.partners) {
      return `Total partner slots must equal ${room.config.partners}`;
    }
    return null;
  }

  async startTrumpSelection(room) {
    room.phase = "trump";
    room.revision = (room.revision || 0) + 1;
    await this.saveRoom();
    this.broadcastRoomState(room);

    for (const ws of this.getSocketsForPlayer(room.highestBidder)) {
      this.sendToSocket(ws, "select_trump");
    }
  }

  async advanceBidder(room) {
    const passedSet = new Set(room.passedPlayers);
    const activePlayers = room.players.filter((id) => !passedSet.has(id));

    if (activePlayers.length <= 1) {
      if (!room.highestBidder) {
        room.highestBidder = activePlayers[0] || room.players[0];
        room.highestBid = room.config.minBid;
      }
      await this.startTrumpSelection(room);
      return;
    }

    let idx = room.players.indexOf(room.currentBidder);
    do {
      idx = (idx + 1) % room.players.length;
    } while (passedSet.has(room.players[idx]));

    room.currentBidder = room.players[idx];
    room.revision = (room.revision || 0) + 1;
    await this.saveRoom();
    this.broadcastRoomState(room);
  }

  async handleRawMessage(ws, rawMessage) {
    if (typeof rawMessage !== "string" || rawMessage.length > MAX_WS_MESSAGE_BYTES) {
      return this.sendError(ws, "Invalid or oversized message");
    }

    if (!this.checkWsRateLimit(ws)) {
      return this.sendError(ws, "Too many requests. Please slow down.");
    }

    let parsed;
    try {
      parsed = JSON.parse(rawMessage);
    } catch {
      return this.sendError(ws, "Malformed message");
    }

    if (!parsed || typeof parsed !== "object" || typeof parsed.event !== "string") {
      return this.sendError(ws, "Malformed message");
    }

    const event = parsed.event;
    const data = parsed.data === undefined ? {} : parsed.data;
    const check = validateEventPayload(event, data);
    if (!check.ok) {
      return this.sendError(ws, check.error);
    }

    try {
      await this.handleEvent(ws, event, data);
    } catch (err) {
      console.error(`Error handling ${event}:`, err);
      this.sendError(ws, "Something went wrong. Please try again.");
    }
  }

  async handleEvent(ws, event, data) {
    const att = this.getAttachment(ws);
    const actionId = data.actionId;

    if (event === "create_room") {
      if (att.playerId) return;
      const roomCode = att.roomCode;
      if (!/^[A-Z0-9]{5}$/.test(roomCode)) {
        return this.sendError(ws, "Invalid room code");
      }

      const existing = await this.getRoom();
      if (existing) {
        return this.sendError(ws, "Room already exists, please try again");
      }

      const finalName = sanitizeName(data.name) || "Player 1";
      const playerId = `p_${crypto.randomUUID()}`;
      const token = randomHex(24);
      const tokenHash = await hashToken(token);

      this.room = createRoomState(roomCode, playerId, finalName, tokenHash, this.now());
      this.recordActionId(this.room, actionId);
      this.setAttachment(ws, { playerId });
      await this.saveRoom();

      this.sendToSocket(ws, "room_created", { roomCode, playerId, token });
      this.broadcastRoomState(this.room);
      return;
    }

    if (event === "join_room") {
      const roomCode = data.roomCode.trim().toUpperCase();
      if (att.playerId) return;

      const room = await this.getRoom();
      if (!room) return this.sendError(ws, "Room not found");
      if (actionId && room.processedActionIds?.includes(actionId)) return;
      if (room.phase !== "waiting") return this.sendError(ws, "Game already started");
      if (room.players.length >= 11) return this.sendError(ws, "Room is full (max 11)");

      const trimmedName = sanitizeName(data.name) || `Player ${room.players.length + 1}`;
      let finalName = trimmedName;
      let suffix = 2;
      const existingNames = Object.values(room.names).map((n) => n.toLowerCase());
      while (existingNames.includes(finalName.toLowerCase())) {
        finalName = `${trimmedName} (${suffix})`;
        suffix++;
      }

      const playerId = `p_${crypto.randomUUID()}`;
      const token = randomHex(24);
      const tokenHash = await hashToken(token);

      room.tokenHashes[playerId] = tokenHash;
      room.players.push(playerId);
      room.names[playerId] = finalName;
      room.waitingCleanupAt = this.now() + WAITING_ABANDON_MS;
      room.revision = (room.revision || 0) + 1;
      this.recordActionId(room, actionId);

      this.setAttachment(ws, { playerId, roomCode });
      await this.saveRoom();

      this.sendToSocket(ws, "joined_room", { roomCode, playerId, token });
      this.broadcastRoomState(room);
      return;
    }

    if (event === "reconnect_room") {
      const { playerId, token, name } = data;
      const roomCode = data.roomCode.trim().toUpperCase();
      const room = await this.getRoom();

      if (!room || !room.players.includes(playerId) || !room.tokenHashes?.[playerId]) {
        return this.sendToSocket(ws, "reconnect_failed");
      }

      const incomingHash = await hashToken(token);
      if (incomingHash !== room.tokenHashes[playerId]) {
        return this.sendToSocket(ws, "reconnect_failed");
      }

      for (const oldWs of this.getSocketsForPlayer(playerId)) {
        if (oldWs !== ws) {
          this.setAttachment(oldWs, { playerId: null });
          this.sendToSocket(oldWs, "session_replaced");
          try {
            oldWs.close(4001, "Session replaced");
          } catch {
            // ignore
          }
        }
      }

      this.setAttachment(ws, { playerId, roomCode });
      const newName = sanitizeName(name);
      if (newName) room.names[playerId] = newName;

      room.disconnected = room.disconnected.filter((id) => id !== playerId);
      delete room.disconnectDeadlines[playerId];
      if (room.phase === "waiting") {
        room.waitingCleanupAt = this.now() + WAITING_ABANDON_MS;
      }
      this.updatePauseState(room);
      room.revision = (room.revision || 0) + 1;

      await this.saveRoom();
      this.sendToSocket(ws, "reconnected_room", { roomCode, playerId });
      this.emitPrivateHand(room, playerId);
      this.broadcastRoomState(room);
      return;
    }

    const room = await this.getRoom();
    const playerId = att.playerId;
    if (!room || !playerId || !room.players.includes(playerId)) return;

    if (actionId && room.processedActionIds?.includes(actionId)) {
      return;
    }

    if (
      REVISION_CHECKED_EVENTS.has(event) &&
      typeof data.expectedRevision === "number" &&
      data.expectedRevision !== (room.revision || 0)
    ) {
      this.sendToSocket(ws, "room_state", this.buildRoomStatePayload(room));
      return this.sendError(ws, "Table state updated — please try again.");
    }

    if (event === "leave_room") {
      this.setAttachment(ws, { playerId: null });
      this.recordActionId(room, actionId);
      if (room.phase === "waiting" || room.phase === "gameover") {
        await this.removeWaitingPlayer(room, playerId);
      } else {
        await this.markDisconnected(room, playerId);
      }
      return;
    }

    if (event === "start_game") {
      if (room.phase !== "waiting") return this.sendError(ws, "Game already started");
      if (room.hostId !== playerId) return this.sendError(ws, "Only host can start");

      for (const pid of [...room.disconnected]) {
        await this.removeWaitingPlayer(room, pid);
      }
      if (!this.room) return;
      if (room.players.length < 5) {
        return this.sendError(ws, "Need at least 5 connected players to start");
      }

      room.config = createGameConfig(room.players.length);
      const hands = dealCards(room.players.length, room.config.decks);

      room.players.forEach((pid, index) => {
        room.hands[pid] = hands[`player${index + 1}`];
        room.scores[pid] = 0;
      });
      room.disconnected = [];
      room.disconnectDeadlines = {};
      room.highestBid = room.config.minBid - 5;
      room.highestBidder = null;
      room.currentBidder = room.players[0];
      room.partnerCardTracker = {};
      room.revealedPartnerCards = {};
      room.trump = null;
      room.trick = [];
      room.leadSuit = null;
      room.leaderIndex = 0;
      room.teamScores = { bidTeam: 0, oppTeam: 0 };
      room.bidTeam = [];
      room.revealedPartners = [];
      room.passedPlayers = [];
      room.phase = "viewing";
      room.gameOver = false;
      room.gameResult = null;
      room.cleanupAt = null;
      room.waitingCleanupAt = null;
      room.paused = false;
      room.pauseReason = null;
      room.viewingRemainingMs = null;
      room.viewingEndsAt = this.now() + VIEWING_DURATION_MS;
      room.revision = (room.revision || 0) + 1;
      this.recordActionId(room, actionId);

      await this.saveRoom();
      this.sendHands(room);
      this.broadcast("viewing_countdown", { seconds: 15 });
      this.broadcastRoomState(room);
      return;
    }

    if (event === "place_bid") {
      const { bid } = data;
      if (room.phase !== "bidding") return;
      if (room.paused) return this.sendError(ws, room.pauseReason || "Game is paused");
      if (room.currentBidder !== playerId) return;

      const minNext = room.highestBid + 5;
      if (bid < minNext || bid > room.config.totalPoints) {
        return this.sendError(ws, `Bid must be between ${minNext} and ${room.config.totalPoints}`);
      }
      if (bid % 5 !== 0) {
        return this.sendError(ws, "Bid must be a multiple of 5");
      }

      room.highestBid = bid;
      room.highestBidder = playerId;
      this.recordActionId(room, actionId);
      this.broadcast("bid_placed", {
        player: playerId,
        name: room.names[playerId],
        bid,
      });
      await this.advanceBidder(room);
      return;
    }

    if (event === "pass_bid") {
      if (room.phase !== "bidding") return;
      if (room.paused) return this.sendError(ws, room.pauseReason || "Game is paused");
      if (room.currentBidder !== playerId) return;

      if (!room.passedPlayers.includes(playerId)) {
        room.passedPlayers.push(playerId);
      }
      this.recordActionId(room, actionId);
      this.broadcast("bid_passed", {
        player: playerId,
        name: room.names[playerId],
      });
      await this.advanceBidder(room);
      return;
    }

    if (event === "choose_trump") {
      if (room.phase !== "trump") return;
      if (room.paused) return this.sendError(ws, room.pauseReason || "Game is paused");
      if (playerId !== room.highestBidder) return;

      room.trump = data.trump === "NONE" ? null : data.trump;
      room.phase = "partner";
      room.partnerCardTracker = {};
      room.revision = (room.revision || 0) + 1;
      this.recordActionId(room, actionId);

      await this.saveRoom();
      this.broadcast("trump_chosen", {
        trump: room.trump,
        name: room.names[playerId],
      });
      this.broadcastRoomState(room);
      this.sendToSocket(ws, "select_partners", {
        count: room.config.partners,
        decks: room.config.decks,
      });
      return;
    }

    if (event === "choose_partners") {
      if (room.phase !== "partner") return;
      if (room.paused) return this.sendError(ws, room.pauseReason || "Game is paused");
      if (playerId !== room.highestBidder) return;

      const partnerError = this.validatePartnerCards(data.cards, room);
      if (partnerError) return this.sendError(ws, partnerError);

      room.partnerCardTracker = {};
      room.revealedPartnerCards = {};
      data.cards.forEach(({ card, quantity }) => {
        room.partnerCardTracker[card] = { needed: quantity, revealed: 0 };
      });

      room.bidTeam = [room.highestBidder];
      room.revealedPartners = [];
      room.phase = "playing";
      room.leaderIndex = room.players.indexOf(room.highestBidder);
      room.trick = [];
      room.leadSuit = null;
      room.teamScores = { bidTeam: 0, oppTeam: 0 };
      room.revision = (room.revision || 0) + 1;
      this.recordActionId(room, actionId);

      await this.saveRoom();
      this.broadcast("partners_set", {
        partnerCards: data.cards,
        bidderName: room.names[room.highestBidder],
        totalPartners: room.config.partners,
      });
      this.broadcastRoomState(room);
      return;
    }

    if (event === "play_card") {
      if (room.phase !== "playing") return;
      if (room.paused) return this.sendError(ws, room.pauseReason || "Game is paused");

      const playerIndex = room.players.indexOf(playerId);
      if (playerIndex === -1) return;

      const expectedIndex = (room.leaderIndex + room.trick.length) % room.players.length;
      if (playerIndex !== expectedIndex) {
        return this.sendError(ws, "Not your turn");
      }

      const hand = room.hands[playerId];
      if (!Array.isArray(hand)) return this.sendError(ws, "Hand not found");

      const leadSuit = room.trick.length === 0 ? null : room.leadSuit;
      if (!canPlayCard(hand, data.card, leadSuit)) {
        return this.sendError(ws, "You must follow the lead suit");
      }

      if (room.trick.length === 0) {
        room.leadSuit = data.card.split("_")[0];
      }

      const cardIndex = hand.indexOf(data.card);
      hand.splice(cardIndex, 1);
      this.emitPrivateHand(room, playerId);

      const tracker = room.partnerCardTracker[data.card];
      if (tracker && tracker.revealed < tracker.needed) {
        tracker.revealed += 1;
        if (!room.revealedPartners.includes(playerId)) {
          room.revealedPartners.push(playerId);
        }
        room.revealedPartnerCards[playerId] = data.card;
        if (!room.bidTeam.includes(playerId)) {
          room.bidTeam.push(playerId);
        }
        this.recalculateTeamScores(room);

        this.broadcast("partner_revealed", {
          player: playerId,
          name: room.names[playerId],
          card: data.card,
          revealedSoFar: tracker.revealed,
          totalNeeded: tracker.needed,
          allPartnersRevealed: Object.values(room.partnerCardTracker).every(
            (entry) => entry.revealed >= entry.needed
          ),
        });
      }

      room.trick.push({ player: playerId, card: data.card, playerIndex });
      this.broadcast("card_played", {
        player: playerId,
        name: room.names[playerId],
        card: data.card,
        trick: room.trick,
      });

      if (room.trick.length === room.players.length) {
        const winner = resolveTrick(room.trick, room.leadSuit, room.trump);
        const points = trickPoints(room.trick);

        room.scores[winner.player] = (room.scores[winner.player] || 0) + points;
        this.recalculateTeamScores(room);
        room.leaderIndex = winner.playerIndex;

        this.broadcast("trick_resolved", {
          winner: winner.player,
          winnerName: room.names[winner.player],
          winningCard: winner.card,
          points,
          teamScores: room.teamScores,
        });

        room.trick = [];
        room.leadSuit = null;
        this.sendHands(room);

        const anyCardsLeft = Object.values(room.hands).some((h) => h.length > 0);
        if (!anyCardsLeft) {
          this.recordActionId(room, actionId);
          await this.endGame(room);
          return;
        }
      }

      room.revision = (room.revision || 0) + 1;
      this.recordActionId(room, actionId);
      await this.saveRoom();
      this.broadcastRoomState(room);
      return;
    }

    if (event === "transfer_host") {
      const { targetPlayerId } = data;
      if (room.hostId !== playerId) return this.sendError(ws, "Only host can transfer host rights");
      if (!room.players.includes(targetPlayerId)) return this.sendError(ws, "Target player not found");

      room.hostId = targetPlayerId;
      room.revision = (room.revision || 0) + 1;
      this.recordActionId(room, actionId);
      await this.saveRoom();
      this.broadcastRoomState(room);
      return;
    }

    if (event === "end_game") {
      if (room.hostId !== playerId) return this.sendError(ws, "Only the host can end the game");
      if (room.phase === "waiting" || room.phase === "gameover") return;
      this.recordActionId(room, actionId);
      await this.endGame(room, `Game ended by host (${room.names[room.hostId] || "Host"}).`, false);
      return;
    }

    if (event === "end_game_and_remove_player") {
      const { targetPlayerId } = data;
      if (room.hostId !== playerId) return this.sendError(ws, "Only host can remove disconnected players");
      if (room.phase === "waiting" || room.phase === "gameover") return;
      if (targetPlayerId === room.hostId) return this.sendError(ws, "Host cannot remove themselves");
      if (!room.players.includes(targetPlayerId)) return this.sendError(ws, "Target player not found");
      if (!room.disconnected.includes(targetPlayerId)) {
        return this.sendError(ws, "Only disconnected players can be removed mid-game");
      }

      this.recordActionId(room, actionId);

      for (const targetWs of this.getSocketsForPlayer(targetPlayerId)) {
        this.setAttachment(targetWs, { playerId: null });
        this.sendToSocket(targetWs, "kicked");
        try {
          targetWs.close(4002, "Removed from paused game");
        } catch {
          // ignore
        }
      }

      this.resetToWaitingLobby(room);
      await this.removeWaitingPlayer(room, targetPlayerId);
      if (!this.room) return;

      for (const pid of room.players) {
        this.emitPrivateHand(room, pid);
      }
      return;
    }

    if (event === "play_again") {
      if (room.phase !== "gameover") return;
      if (room.hostId !== playerId) {
        return this.sendError(ws, "Only host can return the table to the waiting room");
      }

      this.recordActionId(room, actionId);
      this.resetToWaitingLobby(room);

      for (const pid of [...room.disconnected]) {
        await this.removeWaitingPlayer(room, pid);
      }
      if (!this.room) return;

      room.revision = (room.revision || 0) + 1;
      for (const pid of room.players) {
        this.emitPrivateHand(room, pid);
      }
      await this.saveRoom();
      this.broadcastRoomState(room);
      return;
    }

    if (event === "kick_player") {
      const { targetPlayerId } = data;
      if (room.hostId !== playerId) return this.sendError(ws, "Only host can kick players");
      if (targetPlayerId === room.hostId) return this.sendError(ws, "Host cannot kick themselves");
      if (!room.players.includes(targetPlayerId)) return this.sendError(ws, "Target player not found");

      if (room.phase === "waiting") {
        this.recordActionId(room, actionId);
        for (const targetWs of this.getSocketsForPlayer(targetPlayerId)) {
          this.setAttachment(targetWs, { playerId: null });
          this.sendToSocket(targetWs, "kicked");
          try {
            targetWs.close(4002, "Kicked");
          } catch {
            // ignore
          }
        }
        await this.removeWaitingPlayer(room, targetPlayerId);
      }
    }
  }

  async markDisconnected(room, playerId) {
    if (!room.disconnected.includes(playerId)) {
      room.disconnected.push(playerId);
    }
    room.disconnectDeadlines[playerId] = this.now() + DISCONNECT_GRACE_MS;
    this.updatePauseState(room);
    room.revision = (room.revision || 0) + 1;
    await this.saveRoom();
    this.broadcast("player_left", { name: room.names[playerId], disconnected: true });
    this.broadcastRoomState(room);
  }

  async handleDisconnect(ws) {
    const att = this.getAttachment(ws);
    this.wsRateWindows.delete(att.connId || "default");
    if (!att.playerId) return;

    const remainingSockets = this.getWebSocketsFn().filter(
      (other) => other !== ws && this.getAttachment(other).playerId === att.playerId
    );
    if (remainingSockets.length > 0) return;

    const room = await this.getRoom();
    if (!room || !room.players.includes(att.playerId)) return;

    await this.markDisconnected(room, att.playerId);
  }

  async handleAlarm() {
    const room = await this.getRoom();
    if (!room) return;

    const now = this.now();
    let changed = false;

    if (room.phase === "viewing" && !room.paused && room.viewingEndsAt && now >= room.viewingEndsAt) {
      room.phase = "bidding";
      room.viewingEndsAt = null;
      room.viewingRemainingMs = null;
      room.revision = (room.revision || 0) + 1;
      changed = true;
      await this.saveRoom();
      this.broadcast("viewing_countdown", { seconds: 0 });
      this.broadcastRoomState(room);
    }

    for (const pid of [...room.disconnected]) {
      const deadline = room.disconnectDeadlines?.[pid];
      if (typeof deadline === "number" && now >= deadline && !room.gameOver) {
        if (room.phase === "waiting") {
          await this.removeWaitingPlayer(room, pid);
          if (!this.room) return;
          changed = true;
        } else {
          await this.endGame(room, `${room.names[pid]} did not reconnect in time. Game ended.`, false);
          return;
        }
      }
    }

    if (room.phase === "waiting" && room.waitingCleanupAt && now >= room.waitingCleanupAt) {
      await this.deleteRoom();
      return;
    }

    if (room.phase === "gameover" && room.cleanupAt && now >= room.cleanupAt) {
      await this.deleteRoom();
      return;
    }

    if (!changed) {
      await this.syncAlarm();
    }
  }
}
