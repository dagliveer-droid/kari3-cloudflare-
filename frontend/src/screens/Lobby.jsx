import { useState, useEffect } from "react";
import { socket } from "../socket";
import { initAudio, playUiSound } from "../audio";
import PillButton from "../components/ui/PillButton";

export default function Lobby({
  onNameChange,
  savedSession,
  onResumeSavedRoom,
  onClearSession,
  initialRoomCode,
  onOpenRules,
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState(initialRoomCode || "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (loading) {
      const t = setTimeout(() => setLoading(false), 2000);
      return () => clearTimeout(t);
    }
  }, [loading]);

  function handleNameChange(value) {
    setName(value);
    onNameChange?.(value);
  }

  function createRoom() {
    if (loading) return;
    if (!name.trim()) {
      setError("Enter your name first");
      return;
    }

    setLoading(true);
    initAudio();
    playUiSound("join");
    setError("");
    const payload = { name: name.trim() };
    if (socket.connected) {
      socket.emit("create_room", payload);
    } else {
      socket.connect();
      socket.once("connect", () => socket.emit("create_room", payload));
    }
  }

  function joinRoom() {
    if (loading) return;
    if (!name.trim()) {
      setError("Enter your name first");
      return;
    }
    if (!code.trim()) {
      setError("Enter a room code");
      return;
    }

    setLoading(true);
    initAudio();
    playUiSound("join");
    setError("");
    const payload = { roomCode: code.trim().toUpperCase(), name: name.trim() };
    if (socket.connected) {
      socket.emit("join_room", payload);
    } else {
      socket.connect();
      socket.once("connect", () => socket.emit("join_room", payload));
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "2rem 1.25rem",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Decorative tilted ivory card silhouettes */}
      <div
        aria-hidden="true"
        className="kaari-deco-card"
        style={{ top: "10%", left: "max(4%, calc(50% - 380px))", transform: "rotate(-14deg)" }}
      />
      <div
        aria-hidden="true"
        className="kaari-deco-card"
        style={{ bottom: "11%", right: "max(4%, calc(50% - 370px))", transform: "rotate(12deg)" }}
      />
      <div
        aria-hidden="true"
        className="kaari-deco-card"
        style={{ top: "24%", right: "max(6%, calc(50% - 330px))", width: "92px", height: "130px", transform: "rotate(22deg)", opacity: 0.55 }}
      />

      <div
        className="kaari-fade-up"
        style={{
          width: "min(460px, 100%)",
          display: "grid",
          gap: "1.5rem",
          position: "relative",
          zIndex: 2,
        }}
      >
        <header style={{ textAlign: "center", display: "grid", gap: "0.45rem" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              color: "var(--kaari-gold)",
              fontSize: "0.78rem",
              letterSpacing: "0.24em",
              textTransform: "uppercase",
              fontWeight: 700,
            }}
          >
            <span>♠</span>
            <span>Evening Table</span>
            <span>♥</span>
          </div>
          <h1
            className="kaari-brand-title"
            style={{
              fontSize: "clamp(2.5rem, 7vw, 3.6rem)",
              lineHeight: 1.05,
            }}
          >
            KAARI 3
          </h1>
          <p style={{ color: "var(--kaari-muted)", fontSize: "0.98rem" }}>
            A quick card game for sharp tables
          </p>
        </header>

        <section
          className="kaari-surface"
          style={{
            padding: "clamp(1.4rem, 4vw, 2rem)",
            display: "grid",
            gap: "1rem",
          }}
        >
          {savedSession?.roomCode && savedSession?.playerId ? (
            <>
              <div style={{ display: "grid", gap: "0.25rem", textAlign: "center" }}>
                <div
                  style={{
                    color: "var(--kaari-champagne)",
                    fontSize: "0.75rem",
                    letterSpacing: "0.14em",
                    textTransform: "uppercase",
                    fontWeight: 700,
                  }}
                >
                  Seat Reserved
                </div>
                <h2
                  style={{
                    fontFamily: "var(--kaari-font-display)",
                    fontSize: "1.65rem",
                    color: "var(--kaari-ivory)",
                  }}
                >
                  Resume your table
                </h2>
                <p style={{ color: "var(--kaari-muted)", fontSize: "0.92rem", marginTop: "0.25rem" }}>
                  <strong style={{ color: "var(--kaari-ivory)" }}>{savedSession.name || "Player"}</strong> in room{" "}
                  <strong style={{ color: "var(--kaari-gold)", letterSpacing: "0.08em" }}>{savedSession.roomCode}</strong>
                </p>
              </div>

              <PillButton variant="gold" onClick={onResumeSavedRoom} style={{ width: "100%" }}>
                Resume Table
              </PillButton>

              <PillButton variant="danger" onClick={onClearSession} style={{ width: "100%" }}>
                Join a different table
              </PillButton>
            </>
          ) : (
            <>
              <div style={{ display: "grid", gap: "0.45rem" }}>
                <label
                  htmlFor="kaari-player-name"
                  style={{
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                    color: "var(--kaari-champagne)",
                    paddingLeft: "0.5rem",
                  }}
                >
                  Player Name
                </label>
                <input
                  id="kaari-player-name"
                  className="kaari-input"
                  placeholder="Enter your name"
                  maxLength={16}
                  value={name}
                  disabled={loading}
                  onChange={event => handleNameChange(event.target.value)}
                  onKeyDown={event => event.key === "Enter" && createRoom()}
                />
              </div>

              {error && (
                <div
                  role="alert"
                  style={{
                    color: "#FFB3A2",
                    background: "rgba(224, 109, 83, 0.16)",
                    border: "1px solid rgba(224, 109, 83, 0.45)",
                    borderRadius: "16px",
                    padding: "0.75rem 1rem",
                    fontSize: "0.88rem",
                    fontWeight: 600,
                  }}
                >
                  {error}
                </div>
              )}

              <PillButton
                variant="gold"
                disabled={loading}
                onClick={createRoom}
                style={{ width: "100%" }}
              >
                {loading ? "Opening Table..." : "Create Table"}
              </PillButton>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.8rem",
                  color: "var(--kaari-muted)",
                  fontSize: "0.8rem",
                  margin: "0.2rem 0",
                }}
              >
                <div style={{ flex: 1, height: "1px", background: "var(--kaari-gold-hairline)" }} />
                <span>or join an existing table</span>
                <div style={{ flex: 1, height: "1px", background: "var(--kaari-gold-hairline)" }} />
              </div>

              <div style={{ display: "grid", gap: "0.45rem" }}>
                <label
                  htmlFor="kaari-room-code"
                  style={{
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                    color: "var(--kaari-muted)",
                    paddingLeft: "0.5rem",
                  }}
                >
                  Room Code
                </label>
                <input
                  id="kaari-room-code"
                  className="kaari-input kaari-input-dark"
                  placeholder="5-letter code"
                  maxLength={5}
                  value={code}
                  disabled={loading}
                  style={{ textTransform: "uppercase", letterSpacing: "0.18em", textAlign: "center" }}
                  onChange={event => setCode(event.target.value.toUpperCase())}
                  onKeyDown={event => event.key === "Enter" && joinRoom()}
                />
              </div>

              <PillButton
                variant="secondary"
                disabled={loading}
                onClick={joinRoom}
                style={{ width: "100%" }}
              >
                {loading ? "Joining..." : "Join Table"}
              </PillButton>
            </>
          )}
        </section>

        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
          <PillButton variant="ghost" onClick={onOpenRules} style={{ fontSize: "0.84rem", padding: "0.55rem 1.15rem" }}>
            📖 Game Rules
          </PillButton>
          <span style={{ color: "var(--kaari-muted)", fontSize: "0.8rem" }}>
            5–11 players · 1–2 decks
          </span>
        </div>
      </div>
    </main>
  );
}
