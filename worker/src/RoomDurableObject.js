import { DurableObject } from "cloudflare:workers";
import deckModule from "./game/deck.js";
import trickModule from "./game/trick.js";
import scoringModule from "./game/scoring.js";
import createGameConfig from "./game/config.js";

const { dealCards, ALL_CARDS } = deckModule;
const { canPlayCard, resolveTrick } = trickModule;
const { trickPoints } = scoringModule;

const DISCONNECT_GRACE_MS = 10 * 60_000;
const GAMEOVER_CLEANUP_MS = 30 * 60_000;
const VIEWING_DURATION_MS = 15_000;
const MAX_WS_MESSAGE_BYTES = 16_384;

function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token) {
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sanitizeName(name) {
  return typeof name === "string" ? name.trim().slice(0, 20) : "";
}

function createRoomState(roomCode, hostPlayerId, hostName, hostTokenHash) {
  return {
    schemaVersion: 1,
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
  };
}

export class RoomDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
  }

  async getRoom() {
    if (!this.room) {
      this.room = (await this.ctx.storage.get("room")) || null;
    }
    return this.room;
  }

  async saveRoom() {
    if (!this.room) return;
    await this.ctx.storage.put("room", this.room);
    await this.syncAlarm();
  }

  async deleteRoom() {
    this.room = null;
    await this.ctx.storage.deleteAll();
  }

  async syncAlarm() {
    if (!this.room) {
      await this.ctx.storage.deleteAlarm();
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

    if (candidates.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }

    const earliest = Math.min(...candidates);
    await this.ctx.storage.setAlarm(earliest);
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
    return this.ctx.getWebSockets().filter((ws) => this.getAttachment(ws).playerId === playerId);
  }

  broadcast(event, data) {
    const payload = JSON.stringify({ event, data });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // Ignore closed socket
      }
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

  broadcastRoomState(room) {
    this.ensureActiveHost(room);
    const disconnectedSet = new Set(room.disconnected);

    this.broadcast("room_state", {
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
    });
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
        room.viewingEndsAt = Date.now() + Math.max(0, room.viewingRemainingMs);
        room.viewingRemainingMs = null;
      }
      return;
    }

    if (!room.paused && room.phase === "viewing" && room.viewingEndsAt) {
      room.viewingRemainingMs = Math.max(0, room.viewingEndsAt - Date.now());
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

  async endGame(room, messageOverride = null, bidWonOverride = null) {
    this.revealUnplayedPartners(room);
    this.recalculateTeamScores(room);

    room.phase = "gameover";
    room.gameOver = true;
    room.paused = false;
    room.pauseReason = null;
    room.viewingEndsAt = null;
    room.viewingRemainingMs = null;
    room.cleanupAt = Date.now() + GAMEOVER_CLEANUP_MS;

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
    await this.saveRoom();
    this.broadcastRoomState(room);
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/exists") {
      const room = await this.getRoom();
      return Response.json({ exists: Boolean(room) });
    }

    const upgrade = request.headers.get("Upgrade");
    if (!upgrade || upgrade.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const roomCode = (url.searchParams.get("roomCode") || "").trim().toUpperCase();
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      connId: crypto.randomUUID(),
      roomCode,
      playerId: null,
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, rawMessage) {
    if (typeof rawMessage !== "string" || rawMessage.length > MAX_WS_MESSAGE_BYTES) {
      return this.sendError(ws, "Invalid or oversized message");
    }

    let parsed;
    try {
      parsed = JSON.parse(rawMessage);
    } catch {
      return this.sendError(ws, "Malformed message");
    }

    if (!parsed || typeof parsed !== "object" || typeof parsed.event !== "string") {
      return;
    }

    const event = parsed.event;
    const data = parsed.data && typeof parsed.data === "object" ? parsed.data : {};

    try {
      await this.handleEvent(ws, event, data);
    } catch (err) {
      console.error(`Error handling ${event}:`, err);
      this.sendError(ws, "Something went wrong. Please try again.");
    }
  }

  async handleEvent(ws, event, data) {
    const att = this.getAttachment(ws);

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

      this.room = createRoomState(roomCode, playerId, finalName, tokenHash);
      this.setAttachment(ws, { playerId });
      await this.saveRoom();

      this.sendToSocket(ws, "room_created", { roomCode, playerId, token });
      this.broadcastRoomState(this.room);
      return;
    }

    if (event === "join_room") {
      const roomCode = typeof data.roomCode === "string" ? data.roomCode.trim().toUpperCase() : att.roomCode;
      if (att.playerId) return;

      const room = await this.getRoom();
      if (!room) return this.sendError(ws, "Room not found");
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

      this.setAttachment(ws, { playerId, roomCode });
      await this.saveRoom();

      this.sendToSocket(ws, "joined_room", { roomCode, playerId, token });
      this.broadcastRoomState(room);
      return;
    }

    if (event === "reconnect_room") {
      const { playerId, token, name } = data;
      const roomCode = typeof data.roomCode === "string" ? data.roomCode.trim().toUpperCase() : att.roomCode;
      const room = await this.getRoom();

      if (
        !room ||
        typeof playerId !== "string" ||
        typeof token !== "string" ||
        !room.players.includes(playerId) ||
        !room.tokenHashes?.[playerId]
      ) {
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
      this.updatePauseState(room);

      await this.saveRoom();
      this.sendToSocket(ws, "reconnected_room", { roomCode, playerId });
      this.emitPrivateHand(room, playerId);
      this.broadcastRoomState(room);
      return;
    }

    const room = await this.getRoom();
    const playerId = att.playerId;
    if (!room || !playerId || !room.players.includes(playerId)) return;

    if (event === "leave_room") {
      this.setAttachment(ws, { playerId: null });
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
      room.paused = false;
      room.pauseReason = null;
      room.viewingRemainingMs = null;
      room.viewingEndsAt = Date.now() + VIEWING_DURATION_MS;

      await this.saveRoom();
      this.sendHands(room);
      this.broadcast("viewing_countdown", { seconds: 15 });
      this.broadcastRoomState(room);
      return;
    }

    if (event === "place_bid") {
      const { bid } = data;
      if (!Number.isInteger(bid)) return this.sendError(ws, "Bid must be a whole number");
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

      const validTrump = ["SPADES", "HEARTS", "CLUBS", "DIAMONDS", "NONE"];
      if (!validTrump.includes(data.trump)) return this.sendError(ws, "Invalid trump choice");

      room.trump = data.trump === "NONE" ? null : data.trump;
      room.phase = "partner";
      room.partnerCardTracker = {};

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
      if (typeof data.card !== "string" || !data.card.includes("_")) {
        return this.sendError(ws, "Malformed card code");
      }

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
          await this.endGame(room);
          return;
        }
      }

      await this.saveRoom();
      this.broadcastRoomState(room);
      return;
    }

    if (event === "transfer_host") {
      const { targetPlayerId } = data;
      if (typeof targetPlayerId !== "string") return this.sendError(ws, "Target player not found");
      if (room.hostId !== playerId) return this.sendError(ws, "Only host can transfer host rights");
      if (!room.players.includes(targetPlayerId)) return this.sendError(ws, "Target player not found");

      room.hostId = targetPlayerId;
      await this.saveRoom();
      this.broadcastRoomState(room);
      return;
    }

    if (event === "end_game") {
      if (room.hostId !== playerId) return this.sendError(ws, "Only the host can end the game");
      if (room.phase === "waiting" || room.phase === "gameover") return;
      await this.endGame(room, `Game ended by host (${room.names[room.hostId] || "Host"}).`, false);
      return;
    }

    if (event === "play_again") {
      if (room.phase !== "gameover") return;
      if (room.hostId !== playerId) {
        return this.sendError(ws, "Only host can return the table to the waiting room");
      }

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

      for (const pid of [...room.disconnected]) {
        await this.removeWaitingPlayer(room, pid);
      }
      if (!this.room) return;

      for (const pid of room.players) {
        this.emitPrivateHand(room, pid);
      }
      await this.saveRoom();
      this.broadcastRoomState(room);
      return;
    }

    if (event === "kick_player") {
      const { targetPlayerId } = data;
      if (typeof targetPlayerId !== "string") return this.sendError(ws, "Target player not found");
      if (room.hostId !== playerId) return this.sendError(ws, "Only host can kick players");
      if (targetPlayerId === room.hostId) return this.sendError(ws, "Host cannot kick themselves");
      if (!room.players.includes(targetPlayerId)) return this.sendError(ws, "Target player not found");

      if (room.phase === "waiting") {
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
    room.disconnectDeadlines[playerId] = Date.now() + DISCONNECT_GRACE_MS;
    this.updatePauseState(room);
    await this.saveRoom();
    this.broadcast("player_left", { name: room.names[playerId], disconnected: true });
    this.broadcastRoomState(room);
  }

  async handleDisconnect(ws) {
    const att = this.getAttachment(ws);
    if (!att.playerId) return;

    const remainingSockets = this.ctx.getWebSockets().filter(
      (other) => other !== ws && this.getAttachment(other).playerId === att.playerId
    );
    if (remainingSockets.length > 0) return;

    const room = await this.getRoom();
    if (!room || !room.players.includes(att.playerId)) return;

    await this.markDisconnected(room, att.playerId);
  }

  async webSocketClose(ws) {
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws) {
    await this.handleDisconnect(ws);
  }

  async alarm() {
    const room = await this.getRoom();
    if (!room) return;

    const now = Date.now();
    let changed = false;

    if (room.phase === "viewing" && !room.paused && room.viewingEndsAt && now >= room.viewingEndsAt) {
      room.phase = "bidding";
      room.viewingEndsAt = null;
      room.viewingRemainingMs = null;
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
          changed = false;
        } else {
          await this.endGame(room, `${room.names[pid]} did not reconnect in time. Game ended.`, false);
          return;
        }
      }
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
