// frontend/src/socket.js
// Lightweight native WebSocket wrapper compatible with the existing Socket.IO call sites.

const API_BASE = import.meta.env.DEV
  ? "http://localhost:8787"
  : import.meta.env.VITE_API_URL || import.meta.env.VITE_SOCKET_URL || window.location.origin;

function toWsBase(httpUrl) {
  const url = new URL(httpUrl, window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.origin;
}

const WS_BASE = toWsBase(API_BASE);

const REVISION_CHECKED_EVENTS = new Set([
  "place_bid",
  "pass_bid",
  "choose_trump",
  "choose_partners",
  "play_card",
]);

class RoomSocket {
  constructor() {
    this.listeners = new Map();
    this.ws = null;
    this.currentRoomCode = null;
    this.shouldReconnect = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 20;
    this.reconnectTimer = null;
    this.pendingMessages = [];
    this.virtualConnected = false;
    this.viewingTimer = null;
    this.lastCountdownSeconds = null;
    this.lastRevision = null;
  }

  get connected() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return true;
    return this.virtualConnected;
  }

  on(event, fn) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(fn);
    return this;
  }

  off(event, fn) {
    const set = this.listeners.get(event);
    if (!set) return this;
    if (fn) {
      set.delete(fn);
    } else {
      set.clear();
    }
    return this;
  }

  once(event, fn) {
    const wrapper = (...args) => {
      this.off(event, wrapper);
      fn(...args);
    };
    return this.on(event, wrapper);
  }

  trigger(event, ...args) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(...args);
      } catch (err) {
        console.error(`Socket listener error for ${event}:`, err);
      }
    }
  }

  stopViewingTimer() {
    if (this.viewingTimer) {
      clearInterval(this.viewingTimer);
      this.viewingTimer = null;
    }
    this.lastCountdownSeconds = null;
  }

  syncViewingTimer(roomState) {
    if (
      roomState &&
      roomState.phase === "viewing" &&
      !roomState.paused &&
      typeof roomState.viewingEndsAt === "number"
    ) {
      const emitTick = () => {
        const seconds = Math.max(0, Math.ceil((roomState.viewingEndsAt - Date.now()) / 1000));
        if (seconds !== this.lastCountdownSeconds) {
          this.lastCountdownSeconds = seconds;
          this.trigger("viewing_countdown", { seconds });
        }
        if (seconds <= 0) {
          this.stopViewingTimer();
        }
      };

      this.stopViewingTimer();
      emitTick();
      this.viewingTimer = setInterval(emitTick, 500);
    } else {
      this.stopViewingTimer();
    }
  }

  connect() {
    this.shouldReconnect = true;
    clearTimeout(this.reconnectTimer);

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return this;
    }

    if (this.currentRoomCode) {
      this.openWebSocket(this.currentRoomCode);
    } else {
      // Lobby/App may call connect() before knowing the roomCode; signal ready so it can emit create/join/reconnect.
      this.virtualConnected = true;
      queueMicrotask(() => {
        if (this.virtualConnected) {
          this.trigger("connect");
        }
      });
    }
    return this;
  }

  disconnect() {
    this.shouldReconnect = false;
    this.virtualConnected = false;
    this.currentRoomCode = null;
    this.pendingMessages = [];
    this.reconnectAttempts = 0;
    clearTimeout(this.reconnectTimer);
    this.stopViewingTimer();

    if (this.ws) {
      const oldWs = this.ws;
      this.ws = null;
      try {
        oldWs.close(1000, "Client disconnect");
      } catch {
        // ignore
      }
    }
    return this;
  }

  openWebSocket(roomCode) {
    const normalized = String(roomCode || "").trim().toUpperCase();
    if (!normalized) return;

    if (this.ws) {
      const prev = this.ws;
      this.ws = null;
      try {
        prev.close(1000, "Switching room");
      } catch {
        // ignore
      }
    }

    this.currentRoomCode = normalized;
    this.virtualConnected = false;

    const ws = new WebSocket(`${WS_BASE}/ws?roomCode=${encodeURIComponent(normalized)}`);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempts = 0;
      const queued = [...this.pendingMessages];
      this.pendingMessages = [];
      for (const msg of queued) {
        ws.send(JSON.stringify(msg));
      }
      this.trigger("connect");
    };

    ws.onmessage = (evt) => {
      if (this.ws !== ws) return;
      let parsed;
      try {
        parsed = JSON.parse(evt.data);
      } catch {
        return;
      }
      if (!parsed || typeof parsed.event !== "string") return;

      if (parsed.event === "room_state") {
        if (typeof parsed.data?.revision === "number") {
          this.lastRevision = parsed.data.revision;
        }
        this.syncViewingTimer(parsed.data);
      }

      if (parsed.event === "kicked" || parsed.event === "session_replaced" || parsed.event === "reconnect_failed") {
        this.shouldReconnect = false;
        this.currentRoomCode = null;
        this.stopViewingTimer();
      }

      this.trigger(parsed.event, parsed.data);
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopViewingTimer();
      this.trigger("disconnect");

      if (this.shouldReconnect && this.currentRoomCode && this.reconnectAttempts < this.maxReconnectAttempts) {
        const delay = Math.min(5000, 1000 * Math.pow(1.5, this.reconnectAttempts));
        this.reconnectAttempts += 1;
        this.reconnectTimer = setTimeout(() => {
          if (this.shouldReconnect && this.currentRoomCode) {
            this.openWebSocket(this.currentRoomCode);
          }
        }, delay);
      }
    };
  }

  async emit(event, data = {}) {
    const payload = data && typeof data === "object" && !Array.isArray(data)
      ? { ...data }
      : {};

    if (!payload.actionId && typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      payload.actionId = crypto.randomUUID();
    }
    if (REVISION_CHECKED_EVENTS.has(event) && typeof this.lastRevision === "number" && payload.expectedRevision === undefined) {
      payload.expectedRevision = this.lastRevision;
    }

    if (event === "create_room") {
      try {
        const res = await fetch(`${API_BASE}/api/rooms`, { method: "POST" });
        if (!res.ok) throw new Error("Failed to allocate room");
        const { roomCode } = await res.json();
        this.pendingMessages.push({ event, data: payload });
        this.openWebSocket(roomCode);
      } catch {
        this.trigger("game_error", { message: "Could not reach game server. Please try again." });
      }
      return this;
    }

    if (event === "join_room" || event === "reconnect_room") {
      const roomCode = typeof payload?.roomCode === "string" ? payload.roomCode.trim().toUpperCase() : "";
      if (!/^[A-Z0-9]{5}$/.test(roomCode)) {
        if (event === "reconnect_room") {
          this.trigger("reconnect_failed");
        } else {
          this.trigger("game_error", { message: "Room not found" });
        }
        return this;
      }

      const needsNewSocket =
        !this.ws ||
        this.currentRoomCode !== roomCode ||
        (this.ws.readyState !== WebSocket.OPEN && this.ws.readyState !== WebSocket.CONNECTING);

      if (needsNewSocket) {
        this.pendingMessages.push({ event, data: payload });
        this.openWebSocket(roomCode);
        return this;
      }
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ event, data: payload }));
    } else if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      this.pendingMessages.push({ event, data: payload });
    }

    if (event === "leave_room") {
      this.lastRevision = null;
      this.disconnect();
    }

    return this;
  }
}

export const socket = new RoomSocket();
