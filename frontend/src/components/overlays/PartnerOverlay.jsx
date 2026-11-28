import { useState } from "react";
import { socket } from "../../socket";
import Card from "../Card";
import PillButton from "../ui/PillButton";
import { ALL_CARDS, formatCard } from "../../constants";
import { initAudio, playUiSound } from "../../audio";

export default function PartnerOverlay({ roomCode, partnerCount, maxDecks }) {
  const [selections, setSelections] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const totalSelected = Object.values(selections).reduce((sum, quantity) => sum + quantity, 0);

  function updateQty(card, delta) {
    if (submitting) return;
    const current = selections[card] || 0;
    const newQty = current + delta;
    if (newQty < 0) return;
    if (newQty > maxDecks) return;
    if (delta > 0 && totalSelected >= partnerCount) return;

    setSelections(prev => {
      const next = { ...prev };
      if (newQty === 0) delete next[card];
      else next[card] = newQty;
      return next;
    });
  }

  function confirm() {
    if (submitting || totalSelected !== partnerCount) return;
    setSubmitting(true);
    initAudio();
    playUiSound("partner");
    const cards = Object.entries(selections).map(([card, quantity]) => ({ card, quantity }));
    socket.emit("choose_partners", { roomCode, cards });
  }

  const summary = Object.entries(selections).map(([card, quantity]) => `${formatCard(card)} ×${quantity}`).join(", ");

  return (
    <div style={overlay} role="dialog" aria-modal="true" aria-labelledby="partner-title">
      <div
        className="kaari-surface kaari-fade-up"
        style={{
          width: "min(780px, 96vw)",
          maxHeight: "92vh",
          overflow: "auto",
          borderRadius: "30px",
          padding: "clamp(1.2rem, 3vw, 1.75rem)",
          display: "grid",
          gap: "1rem",
        }}
      >
        <div style={{ textAlign: "center", display: "grid", gap: "0.35rem" }}>
          <h2 id="partner-title" style={{ fontFamily: "var(--kaari-font-display)", fontSize: "2rem", color: "var(--kaari-ivory)" }}>
            Choose Secret Partners
          </h2>
          <p style={{ color: "var(--kaari-muted)", fontSize: "0.94rem", lineHeight: 1.55 }}>
            Call <strong style={{ color: "var(--kaari-gold)" }}>{partnerCount}</strong> partner card{partnerCount > 1 ? "s" : ""}.
            {maxDecks === 2 ? " Set quantity to 2 on one card to call both copies." : ""}
          </p>
        </div>

        <div style={{ display: "grid", gap: "0.85rem" }}>
          {["SPADES", "HEARTS", "CLUBS", "DIAMONDS"].map(suit => (
            <div
              key={suit}
              style={{
                borderRadius: "22px",
                padding: "0.9rem",
                background: "rgba(28, 10, 16, 0.65)",
                border: "1px solid rgba(212, 175, 55, 0.2)",
              }}
            >
              <div style={{ marginBottom: "0.65rem", color: "var(--kaari-champagne)", fontSize: "0.74rem", textTransform: "uppercase", letterSpacing: "0.12em", fontWeight: 700 }}>
                {suit}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
                {ALL_CARDS.filter(card => card.startsWith(suit)).map(card => {
                  const quantity = selections[card] || 0;
                  return (
                    <div key={card} style={{ display: "grid", gap: "0.35rem", justifyItems: "center" }}>
                      <Card card={card} small selected={quantity > 0} onClick={() => updateQty(card, quantity === 0 ? 1 : -quantity)} />
                      <div
                        style={{
                          borderRadius: "999px",
                          padding: "0.18rem 0.25rem",
                          display: "flex",
                          alignItems: "center",
                          gap: "0.2rem",
                          background: "rgba(45, 17, 27, 0.95)",
                          border: "1px solid rgba(212, 175, 55, 0.25)",
                        }}
                      >
                        <button type="button" style={qtyBtn} aria-label={`Decrease ${card}`} onClick={() => updateQty(card, -1)}>-</button>
                        <span style={{ minWidth: "18px", textAlign: "center", color: quantity > 0 ? "var(--kaari-gold)" : "var(--kaari-muted)", fontWeight: 800, fontSize: "0.8rem" }}>
                          {quantity}
                        </span>
                        <button type="button" style={qtyBtn} aria-label={`Increase ${card}`} onClick={() => updateQty(card, 1)}>+</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div
          style={{
            borderRadius: "20px",
            padding: "0.9rem 1.1rem",
            background: "rgba(28, 10, 16, 0.78)",
            border: "1px solid var(--kaari-gold-hairline)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.8rem",
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontWeight: 700, color: "var(--kaari-champagne)", fontSize: "0.82rem" }}>Selected Partners</div>
            <div style={{ color: "var(--kaari-ivory)", fontSize: "0.92rem" }}>
              {summary || "None yet"} ({totalSelected}/{partnerCount})
            </div>
          </div>
          <PillButton
            variant="gold"
            onClick={confirm}
            disabled={submitting || totalSelected !== partnerCount}
            style={{ minWidth: "200px" }}
          >
            Confirm Partners
          </PillButton>
        </div>
      </div>
    </div>
  );
}

const overlay = {
  position: "fixed",
  inset: 0,
  background: "rgba(18, 5, 10, 0.76)",
  backdropFilter: "blur(8px)",
  display: "grid",
  placeItems: "center",
  zIndex: 100,
  padding: "1rem",
};

const qtyBtn = {
  width: "26px",
  height: "26px",
  borderRadius: "999px",
  border: "1px solid rgba(212, 175, 55, 0.28)",
  background: "rgba(28, 10, 16, 0.9)",
  color: "var(--kaari-ivory)",
  cursor: "pointer",
  fontWeight: 700,
};
