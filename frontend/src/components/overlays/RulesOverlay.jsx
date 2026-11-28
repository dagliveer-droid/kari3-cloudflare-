import { useEffect } from "react";
import PillButton from "../ui/PillButton";

export default function RulesOverlay({ onClose }) {
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      style={overlayStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="kaari-surface kaari-fade-up"
        style={{
          width: "min(680px, 94vw)",
          maxHeight: "88vh",
          borderRadius: "30px",
          padding: "clamp(1.2rem, 3vw, 2rem)",
          display: "flex",
          flexDirection: "column",
          gap: "1.1rem",
          overflowY: "auto",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: "1px solid var(--kaari-gold-hairline)",
            paddingBottom: "0.85rem",
          }}
        >
          <div>
            <div
              style={{
                fontSize: "0.72rem",
                color: "var(--kaari-gold)",
                textTransform: "uppercase",
                letterSpacing: "0.14em",
                fontWeight: 700,
              }}
            >
              How to Play
            </div>
            <h2
              id="rules-title"
              style={{
                fontFamily: "var(--kaari-font-display)",
                fontSize: "1.8rem",
                color: "var(--kaari-ivory)",
                marginTop: "0.15rem",
              }}
            >
              📖 Kaari 3 Rules
            </h2>
          </div>
          <button
            type="button"
            className="kaari-btn kaari-btn-ghost"
            onClick={onClose}
            aria-label="Close rules"
            style={{
              width: "44px",
              height: "44px",
              padding: 0,
              borderRadius: "50%",
              fontSize: "1.05rem",
            }}
          >
            ✕
          </button>
        </div>

        <div style={{ display: "grid", gap: "0.9rem", fontSize: "0.92rem", lineHeight: 1.6, color: "var(--kaari-ivory)" }}>
          <div style={cardSectionStyle}>
            <div style={sectionTitleStyle}>🎯 Objective &amp; Overview</div>
            <p style={{ color: "var(--kaari-muted)" }}>
              Kaari 3 is a strategic trick-taking card game for <strong style={{ color: "var(--kaari-ivory)" }}>5 to 11 players</strong>.
              Players compete in an auction to win the bid. The highest bidder chooses the <strong style={{ color: "var(--kaari-ivory)" }}>Trump Suit</strong> and names <strong style={{ color: "var(--kaari-ivory)" }}>Secret Partners</strong>.
              The Bidder’s Team aims to capture enough points to fulfill their bid, while the Defending Team attempts to stop them.
            </p>
          </div>

          <div style={cardSectionStyle}>
            <div style={sectionTitleStyle}>💎 Card Points &amp; Scoring</div>
            <p style={{ color: "var(--kaari-muted)", marginBottom: "0.8rem" }}>
              Only specific cards carry points. All other cards carry zero points:
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                gap: "0.6rem",
              }}
            >
              <div style={pointBadgeStyle("#FFB3A2", "rgba(224, 109, 83, 0.16)", "rgba(224, 109, 83, 0.4)")}>
                <div style={{ fontSize: "1.15rem", fontWeight: 800 }}>♠ 3</div>
                <div style={{ fontSize: "0.78rem", color: "var(--kaari-muted)" }}>Kaari Teedi</div>
                <div style={{ fontSize: "1rem", fontWeight: 800, marginTop: "0.2rem" }}>30 Points</div>
              </div>

              <div style={pointBadgeStyle("#A7DFBA", "rgba(111, 168, 132, 0.16)", "rgba(111, 168, 132, 0.4)")}>
                <div style={{ fontSize: "1.15rem", fontWeight: 800 }}>10, J, Q, K, A</div>
                <div style={{ fontSize: "0.78rem", color: "var(--kaari-muted)" }}>All suits</div>
                <div style={{ fontSize: "1rem", fontWeight: 800, marginTop: "0.2rem" }}>10 Points each</div>
              </div>

              <div style={pointBadgeStyle("var(--kaari-champagne)", "rgba(212, 175, 55, 0.16)", "rgba(212, 175, 55, 0.4)")}>
                <div style={{ fontSize: "1.15rem", fontWeight: 800 }}>5</div>
                <div style={{ fontSize: "0.78rem", color: "var(--kaari-muted)" }}>All suits</div>
                <div style={{ fontSize: "1rem", fontWeight: 800, marginTop: "0.2rem" }}>5 Points each</div>
              </div>

              <div style={pointBadgeStyle("var(--kaari-muted)", "rgba(250, 244, 234, 0.06)", "rgba(250, 244, 234, 0.14)")}>
                <div style={{ fontSize: "1.15rem", fontWeight: 800 }}>2, 4, 6, 7, 8, 9</div>
                <div style={{ fontSize: "0.78rem", color: "var(--kaari-muted)" }}>Except ♠3</div>
                <div style={{ fontSize: "1rem", fontWeight: 800, marginTop: "0.2rem" }}>0 Points</div>
              </div>
            </div>

            <div style={{ marginTop: "0.75rem", fontSize: "0.84rem", color: "var(--kaari-muted)" }}>
              • <strong style={{ color: "var(--kaari-ivory)" }}>5–7 Players:</strong> 1 Deck (250 total points in play, min bid: 125)<br />
              • <strong style={{ color: "var(--kaari-ivory)" }}>8–11 Players:</strong> 2 Decks (500 total points in play, min bid: 250)
            </div>
          </div>

          <div style={cardSectionStyle}>
            <div style={sectionTitleStyle}>🗣️ Bidding &amp; Choosing Trump</div>
            <ul style={{ paddingLeft: "1.2rem", color: "var(--kaari-muted)", display: "grid", gap: "0.4rem" }}>
              <li>Bidding starts from the minimum bid and advances in <strong style={{ color: "var(--kaari-ivory)" }}>increments of 5</strong>.</li>
              <li>You may raise the highest bid or click <strong style={{ color: "var(--kaari-ivory)" }}>Pass</strong>. Once you pass, you cannot bid again in this round.</li>
              <li>The highest bidder wins the auction and picks the <strong style={{ color: "var(--kaari-ivory)" }}>Trump Suit</strong> (♠ Spades, ♥ Hearts, ♣ Clubs, ♦ Diamonds) or <strong style={{ color: "var(--kaari-ivory)" }}>No Trump</strong>.</li>
            </ul>
          </div>

          <div style={cardSectionStyle}>
            <div style={sectionTitleStyle}>🤝 Secret Partners</div>
            <p style={{ color: "var(--kaari-muted)", marginBottom: "0.6rem" }}>
              The bid winner chooses secret partner cards (e.g. ♠A or ♥K):
            </p>
            <ul style={{ paddingLeft: "1.2rem", color: "var(--kaari-muted)", display: "grid", gap: "0.35rem" }}>
              <li><strong style={{ color: "var(--kaari-ivory)" }}>5–6 Players:</strong> 1 Partner card called</li>
              <li><strong style={{ color: "var(--kaari-ivory)" }}>7–9 Players:</strong> 2 Partner cards called</li>
              <li><strong style={{ color: "var(--kaari-ivory)" }}>10–11 Players:</strong> 3 Partner cards called</li>
              <li>Whoever holds a called partner card secretly joins the <strong style={{ color: "var(--kaari-ivory)" }}>Bid Team</strong>!</li>
              <li><strong style={{ color: "var(--kaari-ivory)" }}>Hidden Identity:</strong> Teammates remain secret until they actually play the called card during a trick.</li>
            </ul>
          </div>

          <div style={cardSectionStyle}>
            <div style={sectionTitleStyle}>🃏 Playing Tricks &amp; Following Suit</div>
            <ul style={{ paddingLeft: "1.2rem", color: "var(--kaari-muted)", display: "grid", gap: "0.35rem" }}>
              <li>The leader plays any card to start a trick.</li>
              <li><strong style={{ color: "var(--kaari-ivory)" }}>Mandatory Follow Suit:</strong> If you hold cards in the lead suit, you <em>must</em> play a card of that suit.</li>
              <li>If you don’t have the lead suit, you can play a <strong style={{ color: "var(--kaari-ivory)" }}>Trump card</strong> (to cut) or discard any other card.</li>
              <li><strong style={{ color: "var(--kaari-ivory)" }}>Card Rank (Highest to Lowest):</strong> A &gt; K &gt; Q &gt; J &gt; 10 &gt; 9 &gt; 8 &gt; 7 &gt; 6 &gt; 5 &gt; 4 &gt; 3 &gt; 2.</li>
              <li>The highest Trump played wins the trick. If no trump was played, the highest card of the lead suit wins.</li>
              <li>The trick winner collects all points in the trick and leads the next trick.</li>
            </ul>
          </div>

          <div style={cardSectionStyle}>
            <div style={sectionTitleStyle}>🏆 Winning the Game</div>
            <p style={{ color: "var(--kaari-muted)" }}>When all tricks are played:</p>
            <div style={{ display: "grid", gap: "0.45rem", marginTop: "0.45rem" }}>
              <div style={{ padding: "0.6rem 0.85rem", borderRadius: "14px", background: "rgba(111, 168, 132, 0.16)", border: "1px solid rgba(111, 168, 132, 0.35)" }}>
                <strong style={{ color: "#A7DFBA" }}>Bid Team Wins:</strong> If (Bidder + Partner points) ≥ Bid Amount.
              </div>
              <div style={{ padding: "0.6rem 0.85rem", borderRadius: "14px", background: "rgba(224, 109, 83, 0.16)", border: "1px solid rgba(224, 109, 83, 0.35)" }}>
                <strong style={{ color: "#FFB3A2" }}>Defenders Win:</strong> If the Bid Team fails to reach their bid target.
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "center", paddingTop: "0.4rem" }}>
          <PillButton variant="gold" onClick={onClose} style={{ minWidth: "200px" }}>
            Got it, Let&apos;s Play!
          </PillButton>
        </div>
      </div>
    </div>
  );
}

const overlayStyle = {
  position: "fixed",
  inset: 0,
  background: "rgba(18, 5, 10, 0.78)",
  backdropFilter: "blur(10px)",
  display: "grid",
  placeItems: "center",
  zIndex: 300,
  padding: "1rem",
};

const cardSectionStyle = {
  borderRadius: "20px",
  padding: "1rem 1.15rem",
  background: "rgba(28, 10, 16, 0.68)",
  border: "1px solid rgba(212, 175, 55, 0.2)",
};

const sectionTitleStyle = {
  fontSize: "1.05rem",
  fontWeight: 700,
  fontFamily: "var(--kaari-font-display)",
  color: "var(--kaari-champagne)",
  marginBottom: "0.4rem",
};

function pointBadgeStyle(textColor, bgColor, borderColor) {
  return {
    borderRadius: "16px",
    padding: "0.65rem 0.75rem",
    background: bgColor,
    border: `1px solid ${borderColor}`,
    color: textColor,
    textAlign: "center",
  };
}
