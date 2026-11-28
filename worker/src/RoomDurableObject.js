import { DurableObject } from "cloudflare:workers";
import { RoomEngine } from "./RoomEngine.js";

export class RoomDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.engine = new RoomEngine(this.ctx.storage, () => this.ctx.getWebSockets());
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/exists") {
      const room = await this.engine.getRoom();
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
    await this.engine.handleRawMessage(ws, rawMessage);
  }

  async webSocketClose(ws) {
    await this.engine.handleDisconnect(ws);
  }

  async webSocketError(ws) {
    await this.engine.handleDisconnect(ws);
  }

  async alarm() {
    await this.engine.handleAlarm();
  }
}
