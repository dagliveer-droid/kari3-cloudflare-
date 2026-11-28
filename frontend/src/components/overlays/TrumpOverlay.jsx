import { useState } from "react";
import { socket } from "../../socket";
import { initAudio, playUiSound } from "../../audio";

const OPTIONS = [
  { key: "SPADES", label: "Spades", icon: "♠", color: "var(--kaari-ivory)" },
  { key: "HEARTS", label: "Hearts", icon: "♥", color: "#F28B7D" },
  { key: "CLUBS", label: "Clubs", icon: "♣", color: "#A7DFBA" },
  { key: "DIAMONDS", label: "Diamonds", icon: "♦", color: "var(--kaari-champagne)" },
  { key: "NONE", label: "No Trump", icon: "✦", color: "var(--kaari-muted)", full: true },
];

export default function TrumpOverlay({ roomCode }) {
  const [submitting, setSubmitting] = useState(false);

  function chooseTrump(trump) {
    if (submitting) return;
    setSubmitting(true);
    initAudio();
    playUiSound("trump");
    socket.emit("choose_trump", { roomCode, trump });
  }

  return (
    <div style={overlay} role="dialog" aria-modal="true" aria-labelledby="trump-title">
      <div
        className="kaari-surface kaari-fade-up"
        style={{
          borderRadius: "30px",
          padding: "clamp(1.4rem, 4vw, 2rem)",
          width: "min(500px, 94vw)",
          display: "grid",
          gap: "1.1rem",
        }}
      >
        <div style={{ textAlign: "center", display: "grid", gap: "0.35rem" }}>
          <h2 id="trump-title" style={{ fontFamily: "var(--kaari-font-display)", fontSize: "2rem", color: "var(--kaari-ivory)" }}>
            Choose Trump
          </h2>
          <p style={{ color: "var(--kaari-muted)", fontSize: "0.94rem" }}>
            You won the bid. Pick the suit that commands this round.
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
          {OPTIONS.map(option => (
            <button
              key={option.key}
              type="button"
              className="kaari-btn kaari-btn-secondary"
              disabled={submitting}
              onClick={() => chooseTrump(option.key)}
              style={{
                borderRadius: "22px",
                minHeight: "104px",
                display: "grid",
                placeItems: "center",
                gap: "0.2rem",
                gridColumn: option.full ? "1 / -1" : "auto",
                color: option.color,
              }}
            >
              <span style={{ fontSize: "2rem", lineHeight: 1 }}>{option.icon}</span>
              <span style={{ fontSize: "0.94rem" }}>{option.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const overlay = {
  position: "fixed",
  inset: 0,
  background: "rgba(18, 5, 10, 0.72)",
  backdropFilter: "blur(8px)",
  display: "grid",
  placeItems: "center",
  zIndex: 100,
  padding: "1rem",
};
