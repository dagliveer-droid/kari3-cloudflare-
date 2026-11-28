import { socket } from "../socket";
import { initAudio, playUiSound } from "../audio";
import PillButton from "../components/ui/PillButton";
import PlayerBadge from "../components/ui/PlayerBadge";

export default function Waiting({
  roomCode,
  players,
  myId,
  hostId,
  onLeaveRoom,
  onOpenRules,
  onShowBanner,
}) {
  const isHost = Boolean(myId && hostId === myId);

  function startGame() {
    initAudio();
    playUiSound("start");
    socket.emit("start_game", { roomCode });
  }

  function copyInvite() {
    const link = `${window.location.origin}/${roomCode}`;
    navigator.clipboard.writeText(link).then(() => {
      onShowBanner?.("Invite link copied to clipboard!");
    }).catch(() => {
      onShowBanner?.(`Invite link: ${link}`);
    });
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "1.75rem 1.25rem",
      }}
    >
      <div
        className="kaari-fade-up"
        style={{
          width: "min(860px, 100%)",
          display: "grid",
          gap: "1.25rem",
        }}
      >
        <section
          className="kaari-surface"
          style={{
            padding: "clamp(1.4rem, 3.5vw, 2.2rem)",
            display: "grid",
            gap: "1.1rem",
            textAlign: "center",
            justifyItems: "center",
          }}
        >
          <div style={{ display: "grid", gap: "0.25rem" }}>
            <h1 className="kaari-brand-title" style={{ fontSize: "clamp(1.8rem, 4vw, 2.4rem)" }}>
              KAARI 3
            </h1>
            <p style={{ color: "var(--kaari-muted)", fontSize: "0.92rem" }}>
              Share this table code with your group
            </p>
          </div>

          {/* Brass/gold room plaque */}
          <div
            style={{
              padding: "0.95rem 2rem",
              borderRadius: "24px",
              background: "linear-gradient(160deg, rgba(28, 10, 16, 0.92), rgba(45, 17, 27, 0.92))",
              border: "1px solid rgba(212, 175, 55, 0.5)",
              boxShadow: "inset 0 1px 0 rgba(243, 217, 153, 0.2), 0 14px 32px rgba(8, 2, 4, 0.5)",
              display: "grid",
              gap: "0.35rem",
              justifyItems: "center",
            }}
          >
            <span
              style={{
                fontSize: "0.7rem",
                color: "var(--kaari-champagne)",
                textTransform: "uppercase",
                letterSpacing: "0.18em",
                fontWeight: 700,
              }}
            >
              Table Code
            </span>
            <div
              style={{
                fontFamily: "var(--kaari-font-display)",
                fontSize: "clamp(2.1rem, 6vw, 2.8rem)",
                letterSpacing: "0.24em",
                color: "var(--kaari-gold)",
                fontWeight: 800,
                paddingLeft: "0.24em",
              }}
            >
              {roomCode}
            </div>
            <PillButton
              variant="ghost"
              onClick={copyInvite}
              style={{ marginTop: "0.3rem", minHeight: "36px", padding: "0.4rem 0.95rem", fontSize: "0.78rem" }}
            >
              🔗 Copy Invite Link
            </PillButton>
          </div>

          <div style={{ color: "var(--kaari-champagne)", fontSize: "0.9rem", fontWeight: 600 }}>
            {players.length}/11 seats · {players.length < 5 ? `Need ${5 - players.length} more to start` : "Ready to deal"}
          </div>
        </section>

        <section
          className="kaari-surface"
          style={{
            padding: "1.25rem",
            display: "grid",
            gap: "0.85rem",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))",
              gap: "0.75rem",
            }}
          >
            {players.map(player => (
              <PlayerBadge
                key={player.id}
                name={player.name}
                isSelf={player.id === myId}
                isHost={player.id === hostId}
                connected={player.connected !== false}
                actions={
                  isHost && player.id !== hostId ? (
                    <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="kaari-btn kaari-btn-ghost"
                        onClick={() => {
                          if (window.confirm(`Transfer host rights to ${player.name}?`)) {
                            socket.emit("transfer_host", { roomCode, targetPlayerId: player.id });
                          }
                        }}
                        style={{ minHeight: "34px", padding: "0.25rem 0.65rem", fontSize: "0.74rem" }}
                      >
                        ★ Host
                      </button>
                      <button
                        type="button"
                        className="kaari-btn kaari-btn-danger"
                        onClick={() => {
                          if (window.confirm(`Are you sure you want to kick ${player.name}?`)) {
                            socket.emit("kick_player", { roomCode, targetPlayerId: player.id });
                          }
                        }}
                        style={{ minHeight: "34px", padding: "0.25rem 0.65rem", fontSize: "0.74rem" }}
                      >
                        Kick
                      </button>
                    </div>
                  ) : null
                }
              />
            ))}
          </div>
        </section>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.9rem" }}>
          {isHost ? (
            <PillButton
              variant="gold"
              onClick={startGame}
              disabled={players.length < 5}
              style={{ minWidth: "230px", fontSize: "1rem" }}
            >
              Start Game
            </PillButton>
          ) : (
            <div
              className="kaari-surface"
              style={{
                borderRadius: "999px",
                padding: "0.75rem 1.4rem",
                color: "var(--kaari-muted)",
                fontSize: "0.9rem",
              }}
            >
              Waiting for the host to start the game
            </div>
          )}

          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "center" }}>
            <PillButton variant="ghost" onClick={onOpenRules} style={{ fontSize: "0.85rem" }}>
              📖 Game Rules
            </PillButton>
            <PillButton variant="danger" onClick={onLeaveRoom} style={{ fontSize: "0.85rem" }}>
              Leave Room
            </PillButton>
          </div>
        </div>
      </div>
    </main>
  );
}
