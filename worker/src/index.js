import { RoomDurableObject } from "./RoomDurableObject.js";

export { RoomDurableObject };

const ROOM_CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

function generateRoomCode() {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += ROOM_CODE_CHARS[bytes[i] % ROOM_CODE_CHARS.length];
  }
  return code;
}

function getCorsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowedRaw = (env.ALLOWED_ORIGINS || "").trim();

  if (!allowedRaw) {
    return {
      "Access-Control-Allow-Origin": origin || "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };
  }

  const allowed = allowedRaw.split(",").map((s) => s.trim()).filter(Boolean);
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

function isOriginAllowed(request, env) {
  const allowedRaw = (env.ALLOWED_ORIGINS || "").trim();
  if (!allowedRaw) return true;
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  const allowed = allowedRaw.split(",").map((s) => s.trim()).filter(Boolean);
  return allowed.includes(origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = getCorsHeaders(request, env);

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
      if (!isOriginAllowed(request, env)) {
        return new Response("Forbidden origin", { status: 403 });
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
