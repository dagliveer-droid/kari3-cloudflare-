import { socket } from "../../socket";
import { initAudio, playUiSound } from "../../audio";
import PillButton from "../ui/PillButton";

export default function GameOverOverlay({ result, roomCode, isHost, hostName, onLeaveRoom }) {
  function playAgain() {
    initAudio();
    playUiSound("start");
    socket.emit("play_again", { roomCode });
  }

  return (
    <div style={overlay} role="dialog" aria-modal="true" aria-labelledby="gameover-title">
      <div
        className="kaari-surface kaari-fade-up"
        style={{
          width: "min(520px, 94vw)",
          borderRadius: "32px",
          padding: "clamp(1.5rem, 4vw, 2.2rem)",
          display: "grid",
          gap: "1.1rem",
          textAlign: "center",
          borderColor: result.bidWon ? "rgba(212, 175, 55, 0.65)" : "rgba(224, 109, 83, 0.5)",
        }}
      >
        <div style={{ display: "grid", gap: "0.35rem" }}>
          <div style={{ color: "var(--kaari-gold)", fontSize: "0.75rem", letterSpacing: "0.2em", textTransform: "uppercase", fontWeight: 700 }}>
            Round Complete
          </div>
          <h2
            id="gameover-title"
            style={{
              fontFamily: "var(--kaari-font-display)",
              fontSize: "2.1rem",
              color: result.bidWon ? "var(--kaari-champagne)" : "#FFB3A2",
            }}
          >
            {result.bidWon ? "Bid Team Wins" : "Bid Team Falls Short"}
          </h2>
          <p style={{ color: "var(--kaari-muted)", lineHeight: 1.55, fontSize: "0.94rem" }}>{result.message}</p>
        </div>

        <div style={{ display: "grid", gap: "0.55rem" }}>
          {[
            { label: "Bid Amount", value: result.bidAmount, color: "var(--kaari-gold)" },
            { label: "Bid Team Score", value: result.bidTeamScore, color: "#A7DFBA" },
            { label: "Opp Team Score", value: result.oppTeamScore, color: "#FFB3A2" },
            { label: "Bid Team", value: result.bidTeam.join(", "), color: "var(--kaari-ivory)" },
            { label: "Opp Team", value: result.oppTeam.join(", "), color: "var(--kaari-ivory)" },
          ].map(row => (
            <div
              key={row.label}
              style={{
                borderRadius: "16px",
                padding: "0.75rem 1rem",
                background: "rgba(28, 10, 16, 0.72)",
                border: "1px solid rgba(212, 175, 55, 0.18)",
                display: "flex",
                justifyContent: "space-between",
                gap: "0.8rem",
                textAlign: "left",
                fontSize: "0.9rem",
              }}
            >
              <span style={{ color: "var(--kaari-muted)" }}>{row.label}</span>
              <span style={{ color: row.color, fontWeight: 700, textAlign: "right" }}>{row.value}</span>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.75rem", marginTop: "0.25rem" }}>
          {isHost ? (
            <PillButton variant="gold" onClick={playAgain} style={{ minWidth: "240px" }}>
              Play Again (Waiting Room)
            </PillButton>
          ) : (
            <div
              style={{
                borderRadius: "999px",
                padding: "0.7rem 1.2rem",
                background: "rgba(28, 10, 16, 0.7)",
                border: "1px solid rgba(212, 175, 55, 0.2)",
                color: "var(--kaari-muted)",
                fontSize: "0.88rem",
              }}
            >
              Waiting for {hostName} to reopen the waiting room...
            </div>
          )}

          <PillButton variant="danger" onClick={onLeaveRoom}>
            Leave Room
          </PillButton>
        </div>
      </div>
    </div>
  );
}

const overlay = {
  position: "fixed",
  inset: 0,
  background: "rgba(18, 5, 10, 0.78)",
  backdropFilter: "blur(10px)",
  display: "grid",
  placeItems: "center",
  zIndex: 200,
  padding: "1rem",
};
