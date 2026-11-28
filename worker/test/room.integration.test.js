const test = require("node:test");
const assert = require("node:assert/strict");

async function loadModules() {
  const engineMod = await import("../src/RoomEngine.js");
  const valMod = await import("../src/validation.js");
  return { ...engineMod, ...valMod };
}

class MockStorage {
  constructor() {
    this.data = new Map();
    this.alarm = null;
  }
  async get(key) {
    return this.data.has(key) ? structuredClone(this.data.get(key)) : undefined;
  }
  async put(key, value) {
    this.data.set(key, structuredClone(value));
  }
  async deleteAll() {
    this.data.clear();
    this.alarm = null;
  }
  async setAlarm(ts) {
    this.alarm = ts;
  }
  async deleteAlarm() {
    this.alarm = null;
  }
}

class MockSocket {
  constructor(roomCode, connId) {
    this.attachment = { connId, roomCode, playerId: null };
    this.sent = [];
    this.closed = false;
    this.closeInfo = null;
  }
  serializeAttachment(obj) {
    this.attachment = obj;
  }
  deserializeAttachment() {
    return this.attachment;
  }
  send(raw) {
    this.sent.push(JSON.parse(raw));
  }
  close(code, reason) {
    this.closed = true;
    this.closeInfo = { code, reason };
  }
  events(name) {
    return this.sent.filter((m) => m.event === name).map((m) => m.data);
  }
  hasEvent(name) {
    return this.sent.some((m) => m.event === name);
  }
  lastEvent(name) {
    const list = this.events(name);
    return list[list.length - 1];
  }
}

function createHarness(startTime = 1_000_000) {
  let now = startTime;
  const storage = new MockStorage();
  const sockets = [];
  const engine = new (createHarness._RoomEngine)(
    storage,
    () => sockets.filter((s) => !s.closed),
    () => now
  );

  async function connectAndSend(event, data, existingSocket = null) {
    const ws = existingSocket || new MockSocket("ABCDE", `c_${sockets.length + 1}`);
    if (!existingSocket) sockets.push(ws);
    await engine.handleRawMessage(ws, JSON.stringify({ event, data }));
    return ws;
  }

  return {
    storage,
    engine,
    sockets,
    getNow: () => now,
    advanceTime: (ms) => {
      now += ms;
    },
    connectAndSend,
  };
}

async function setupFivePlayerGame(harness) {
  const hostWs = await harness.connectAndSend("create_room", { name: "Host", actionId: "a1" });
  const created = hostWs.lastEvent("room_created");
  const players = [{ ws: hostWs, ...created }];

  for (let i = 2; i <= 5; i++) {
    const ws = await harness.connectAndSend("join_room", {
      roomCode: "ABCDE",
      name: `P${i}`,
      actionId: `join_${i}`,
    });
    const joined = ws.lastEvent("joined_room");
    players.push({ ws, ...joined });
  }

  await harness.connectAndSend("start_game", { roomCode: "ABCDE", actionId: "start_1" }, hostWs);
  return players;
}

test("strict payload validation rejects bad events, unknown fields, and invalid values", async () => {
  const { validateEventPayload } = await loadModules();

  assert.equal(validateEventPayload("unknown_event", {}).ok, false);
  assert.equal(validateEventPayload("create_room", { name: "A", extra: 1 }).ok, false);
  assert.equal(validateEventPayload("place_bid", { roomCode: "ABCDE", bid: "150" }).ok, false);
  assert.equal(validateEventPayload("place_bid", { roomCode: "BAD", bid: 150 }).ok, false);
  assert.equal(validateEventPayload("play_card", { roomCode: "ABCDE", card: "JOKER_1" }).ok, false);
  assert.equal(validateEventPayload("create_room", { name: "Alice", actionId: "id-1" }).ok, true);
});

test("refresh, reconnect, duplicate tabs, and automatic host transfer", async () => {
  const { RoomEngine } = await loadModules();
  createHarness._RoomEngine = RoomEngine;
  const h = createHarness();
  const players = await setupFivePlayerGame(h);

  const host = players[0];
  const p2 = players[1];

  // Duplicate tab reconnects as Host
  const tab2 = await h.connectAndSend("reconnect_room", {
    roomCode: "ABCDE",
    playerId: host.playerId,
    token: host.token,
  });
  assert.equal(host.ws.closed, true);
  assert.ok(host.ws.hasEvent("session_replaced"));
  assert.equal(tab2.lastEvent("reconnected_room").playerId, host.playerId);
  assert.equal(tab2.lastEvent("your_hand").length > 0, true);

  // Closing the replaced old socket must NOT mark Host disconnected
  await h.engine.handleDisconnect(host.ws);
  assert.equal(tab2.lastEvent("room_state").paused, false);

  // Bad token is rejected
  const badWs = await h.connectAndSend("reconnect_room", {
    roomCode: "ABCDE",
    playerId: host.playerId,
    token: "00000000000000000000000000000000",
  });
  assert.ok(badWs.hasEvent("reconnect_failed"));

  // Host disconnects -> host rights automatically transfer to P2
  tab2.close(1000, "away");
  await h.engine.handleDisconnect(tab2);
  const pausedState = p2.ws.lastEvent("room_state");
  assert.equal(pausedState.paused, true);
  assert.equal(pausedState.hostId, p2.playerId);
});

test("pause/resume preserves viewing countdown, and alarm expiry advances phases", async () => {
  const { RoomEngine, VIEWING_DURATION_MS, DISCONNECT_GRACE_MS } = await loadModules();
  createHarness._RoomEngine = RoomEngine;
  const h = createHarness();
  const players = await setupFivePlayerGame(h);

  // Advance 5s into 15s viewing window, then P3 disconnects
  h.advanceTime(5_000);
  players[2].ws.close(1000, "drop");
  await h.engine.handleDisconnect(players[2].ws);
  assert.equal(players[0].ws.lastEvent("room_state").paused, true);

  // Alarm during pause must NOT advance to bidding
  h.advanceTime(20_000);
  await h.engine.handleAlarm();
  assert.equal(players[0].ws.lastEvent("room_state").phase, "viewing");

  // P3 reconnects -> remaining ~10s viewing resumes
  const p3New = await h.connectAndSend("reconnect_room", {
    roomCode: "ABCDE",
    playerId: players[2].playerId,
    token: players[2].token,
  });
  assert.equal(p3New.lastEvent("room_state").paused, false);

  // After remaining viewing time elapses, alarm transitions to bidding
  h.advanceTime(VIEWING_DURATION_MS);
  await h.engine.handleAlarm();
  assert.equal(players[0].ws.lastEvent("room_state").phase, "bidding");

  // P4 disconnects and does not return for 10 minutes -> alarm ends game
  players[3].ws.close(1000, "gone");
  await h.engine.handleDisconnect(players[3].ws);
  h.advanceTime(DISCONNECT_GRACE_MS + 1000);
  await h.engine.handleAlarm();
  assert.equal(players[0].ws.lastEvent("room_state").phase, "gameover");
});

test("idempotency deduplicates actionId and rejects stale expectedRevision", async () => {
  const { RoomEngine, VIEWING_DURATION_MS } = await loadModules();
  createHarness._RoomEngine = RoomEngine;
  const h = createHarness();
  const players = await setupFivePlayerGame(h);

  h.advanceTime(VIEWING_DURATION_MS + 100);
  await h.engine.handleAlarm();
  const state = players[0].ws.lastEvent("room_state");
  assert.equal(state.phase, "bidding");

  // Host (players[0]) places bid with actionId + expectedRevision
  await h.connectAndSend(
    "place_bid",
    { roomCode: "ABCDE", bid: 155, actionId: "bid-1", expectedRevision: state.revision },
    players[0].ws
  );
  const afterBid = players[1].ws.lastEvent("room_state");
  assert.equal(afterBid.highestBid, 155);
  const revAfterBid = afterBid.revision;

  // Duplicate retry of same actionId is ignored without error or double mutation
  await h.connectAndSend(
    "place_bid",
    { roomCode: "ABCDE", bid: 155, actionId: "bid-1", expectedRevision: state.revision },
    players[0].ws
  );
  assert.equal(players[1].ws.lastEvent("room_state").revision, revAfterBid);

  // Stale expectedRevision from P2 is rejected cleanly
  await h.connectAndSend(
    "place_bid",
    { roomCode: "ABCDE", bid: 160, actionId: "bid-stale", expectedRevision: state.revision },
    players[1].ws
  );
  assert.match(players[1].ws.lastEvent("game_error").message, /Table state updated/);
});

test("host can kick disconnected player mid-game and return everyone to waiting lobby", async () => {
  const { RoomEngine, VIEWING_DURATION_MS } = await loadModules();
  createHarness._RoomEngine = RoomEngine;
  const h = createHarness();
  const players = await setupFivePlayerGame(h);

  h.advanceTime(VIEWING_DURATION_MS + 100);
  await h.engine.handleAlarm();

  // P5 disconnects mid-game
  const p5 = players[4];
  p5.ws.close(1000, "offline");
  await h.engine.handleDisconnect(p5.ws);
  assert.equal(players[0].ws.lastEvent("room_state").paused, true);

  // Non-host cannot kick
  await h.connectAndSend(
    "end_game_and_remove_player",
    { roomCode: "ABCDE", targetPlayerId: p5.playerId, actionId: "kick-unauth" },
    players[1].ws
  );
  assert.match(players[1].ws.lastEvent("game_error").message, /Only host/);

  // Host kicks disconnected P5 and returns table to waiting lobby
  await h.connectAndSend(
    "end_game_and_remove_player",
    { roomCode: "ABCDE", targetPlayerId: p5.playerId, actionId: "kick-p5" },
    players[0].ws
  );

  const lobbyState = players[0].ws.lastEvent("room_state");
  assert.equal(lobbyState.phase, "waiting");
  assert.equal(lobbyState.paused, false);
  assert.equal(lobbyState.players.length, 4);
  assert.equal(lobbyState.players.some((p) => p.id === p5.playerId), false);
  assert.deepEqual(players[0].ws.lastEvent("your_hand"), []);

  // Revoked P5 cannot reconnect
  const retryP5 = await h.connectAndSend("reconnect_room", {
    roomCode: "ABCDE",
    playerId: p5.playerId,
    token: p5.token,
  });
  assert.ok(retryP5.hasEvent("reconnect_failed"));
});

test("abandoned waiting room is cleaned up after WAITING_ABANDON_MS", async () => {
  const { RoomEngine, WAITING_ABANDON_MS } = await loadModules();
  createHarness._RoomEngine = RoomEngine;
  const h = createHarness();

  await h.connectAndSend("create_room", { name: "Host", actionId: "c1" });
  assert.ok(await h.storage.get("room"));

  h.advanceTime(WAITING_ABANDON_MS + 1000);
  await h.engine.handleAlarm();
  assert.equal(await h.storage.get("room"), undefined);
});
