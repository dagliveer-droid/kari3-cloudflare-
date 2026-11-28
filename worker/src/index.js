import { RoomDurableObject } from "./RoomDurableObject.js";

export { RoomDurableObject };

const ROOM_CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const RATE_WINDOW_MS = 60_000;
const CREATE_ROOM_LIMIT = 10;
const WS_CONNECT_LIMIT = 30;
const ipBuckets = new Map();

function generateRoomCode() {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += ROOM_CODE_CHARS[bytes[i] % ROOM_CODE_CHARS.length];
  }
  return code;
}

function isLocalDevHost(url) {
  return url.hostname === "localhost" || url.hostname === "127.0.0.1";
}

function parseAllowedOrigins(env) {
  return (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function isOriginAllowed(request, env, url) {
  const allowed = parseAllowedOrigins(env);
  const origin = request.headers.get("Origin");

  if (allowed.length === 0) {
    return isLocalDevHost(url);
  }

  return Boolean(origin && allowed.includes(origin));
}

function getCorsHeaders(request, env, url) {
  const origin = request.headers.get("Origin");
  const allowed = parseAllowedOrigins(env);

  if (allowed.length === 0) {
    if (!isLocalDevHost(url)) return null;
    return {
      "Access-Control-Allow-Origin": origin || "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };
  }

  if (origin && allowed.includes(origin)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };
  }

  return null;
}

function checkRateLimit(key, limit) {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  const timestamps = (ipBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (timestamps.length >= limit) {
    ipBuckets.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  ipBuckets.set(key, timestamps);
  if (ipBuckets.size > 5000) {
    for (const [k, vals] of ipBuckets.entries()) {
      if (vals.every((ts) => ts <= cutoff)) ipBuckets.delete(k);
    }
  }
  return true;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = getCorsHeaders(request, env, url);
    const clientIp = request.headers.get("CF-Connecting-IP") || "local";

    if (request.method === "OPTIONS") {
      if (!corsHeaders) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json(
        { ok: true, runtime: "cloudflare-workers" },
        { headers: corsHeaders || {} }
      );
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      if (!corsHeaders) {
        return Response.json({ error: "Origin not allowed" }, { status: 403 });
      }
      if (!checkRateLimit(`create:${clientIp}`, CREATE_ROOM_LIMIT)) {
        return Response.json(
          { error: "Too many rooms created. Please wait a minute." },
          { status: 429, headers: corsHeaders }
        );
      }

      for (let attempt = 0; attempt < 5; attempt++) {
        const roomCode = generateRoomCode();
        const stub = env.ROOMS.get(env.ROOMS.idFromName(roomCode));
        const res = await stub.fetch("https://room/exists");
        const { exists } = await res.json();
        if (!exists) {
          return Response.json({ roomCode }, { headers: corsHeaders });
        }
      }

      return Response.json(
        { error: "Could not allocate room code, please try again" },
        { status: 503, headers: corsHeaders }
      );
    }

    if (url.pathname === "/ws") {
      if (!isOriginAllowed(request, env, url)) {
        return new Response("Forbidden origin", { status: 403 });
      }
      if (!checkRateLimit(`ws:${clientIp}`, WS_CONNECT_LIMIT)) {
        return new Response("Too many connection attempts", { status: 429 });
      }

      const upgrade = request.headers.get("Upgrade");
      if (!upgrade || upgrade.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 426 });
      }

      const roomCode = (url.searchParams.get("roomCode") || "").trim().toUpperCase();
      if (!/^[A-Z0-9]{5}$/.test(roomCode)) {
        return new Response("Invalid room code", { status: 400 });
      }

      const stub = env.ROOMS.get(env.ROOMS.idFromName(roomCode));
      return stub.fetch(request);
    }

    return new Response("Not found", { status: 404, headers: corsHeaders || {} });
  },
};
