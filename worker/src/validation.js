const VALID_TRUMPS = new Set(["SPADES", "HEARTS", "CLUBS", "DIAMONDS", "NONE"]);
const ROOM_CODE_RE = /^[A-Za-z0-9]{5}$/;
const CARD_RE = /^(SPADES|HEARTS|CLUBS|DIAMONDS)_(2|3|4|5|6|7|8|9|10|J|Q|K|A)$/;

const ALLOWED_KEYS = {
  create_room: new Set(["name", "actionId", "expectedRevision"]),
  join_room: new Set(["roomCode", "name", "actionId", "expectedRevision"]),
  reconnect_room: new Set(["roomCode", "playerId", "token", "name", "actionId", "expectedRevision"]),
  start_game: new Set(["roomCode", "actionId", "expectedRevision"]),
  place_bid: new Set(["roomCode", "bid", "actionId", "expectedRevision"]),
  pass_bid: new Set(["roomCode", "actionId", "expectedRevision"]),
  choose_trump: new Set(["roomCode", "trump", "actionId", "expectedRevision"]),
  choose_partners: new Set(["roomCode", "cards", "actionId", "expectedRevision"]),
  play_card: new Set(["roomCode", "card", "actionId", "expectedRevision"]),
  transfer_host: new Set(["roomCode", "targetPlayerId", "actionId", "expectedRevision"]),
  end_game: new Set(["roomCode", "actionId", "expectedRevision"]),
  end_game_and_remove_player: new Set(["roomCode", "targetPlayerId", "actionId", "expectedRevision"]),
  play_again: new Set(["roomCode", "actionId", "expectedRevision"]),
  kick_player: new Set(["roomCode", "targetPlayerId", "actionId", "expectedRevision"]),
  leave_room: new Set(["actionId", "expectedRevision"]),
};

function isPlainObject(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

export function validateEventPayload(event, data) {
  const allowedKeys = ALLOWED_KEYS[event];
  if (!allowedKeys) {
    return { ok: false, error: "Unknown event" };
  }

  if (data === undefined || data === null) {
    if (event === "leave_room") return { ok: true };
    return { ok: false, error: "Invalid payload" };
  }

  if (!isPlainObject(data)) {
    return { ok: false, error: "Payload must be an object" };
  }

  for (const key of Object.keys(data)) {
    if (!allowedKeys.has(key)) {
      return { ok: false, error: `Unexpected field: ${key}` };
    }
  }

  if (data.actionId !== undefined && (typeof data.actionId !== "string" || data.actionId.length === 0 || data.actionId.length > 64)) {
    return { ok: false, error: "Invalid actionId" };
  }

  if (data.expectedRevision !== undefined && (!Number.isInteger(data.expectedRevision) || data.expectedRevision < 0)) {
    return { ok: false, error: "Invalid expectedRevision" };
  }

  if (data.name !== undefined && (typeof data.name !== "string" || data.name.length > 40)) {
    return { ok: false, error: "Invalid name" };
  }

  if (allowedKeys.has("roomCode")) {
    if (typeof data.roomCode !== "string" || !ROOM_CODE_RE.test(data.roomCode.trim())) {
      return { ok: false, error: "Invalid room code" };
    }
  }

  if (event === "reconnect_room") {
    if (typeof data.playerId !== "string" || data.playerId.length === 0 || data.playerId.length > 64) {
      return { ok: false, error: "Invalid playerId" };
    }
    if (typeof data.token !== "string" || data.token.length < 16 || data.token.length > 128) {
      return { ok: false, error: "Invalid token" };
    }
  }

  if (event === "place_bid") {
    if (!Number.isInteger(data.bid) || data.bid < 0 || data.bid > 10000) {
      return { ok: false, error: "Bid must be a whole number" };
    }
  }

  if (event === "choose_trump") {
    if (typeof data.trump !== "string" || !VALID_TRUMPS.has(data.trump)) {
      return { ok: false, error: "Invalid trump choice" };
    }
  }

  if (event === "choose_partners") {
    if (!Array.isArray(data.cards) || data.cards.length === 0 || data.cards.length > 10) {
      return { ok: false, error: "Invalid partner selection" };
    }
    for (const entry of data.cards) {
      if (!isPlainObject(entry) || typeof entry.card !== "string" || !CARD_RE.test(entry.card)) {
        return { ok: false, error: "Invalid partner card" };
      }
      if (!Number.isInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > 4) {
        return { ok: false, error: "Invalid partner quantity" };
      }
    }
  }

  if (event === "play_card") {
    if (typeof data.card !== "string" || !CARD_RE.test(data.card)) {
      return { ok: false, error: "Malformed card code" };
    }
  }

  if (event === "transfer_host" || event === "kick_player" || event === "end_game_and_remove_player") {
    if (typeof data.targetPlayerId !== "string" || data.targetPlayerId.length === 0 || data.targetPlayerId.length > 64) {
      return { ok: false, error: "Target player not found" };
    }
  }

  return { ok: true };
}
