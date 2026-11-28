import { useState } from "react";
import { cardToImage, SUIT_SYMBOLS } from "../constants";

export default function Card({ card, small, selected, disabled, onClick }) {
  const [imgError, setImgError] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [suit, rank] = card.split("_");
  const isKaariTeedi = suit === "SPADES" && rank === "3";
  const isRed = ["HEARTS", "DIAMONDS"].includes(suit);

  const width = small ? 76 : 102;
  const height = small ? 108 : 144;

  const liftY = selected ? -14 : hovered && !disabled ? -7 : 0;
  const tilt = selected ? -1.5 : hovered && !disabled ? -1 : 0;

  const baseStyle = {
    width,
    height,
    padding: 0,
    borderRadius: "18px",
    cursor: disabled ? "not-allowed" : onClick ? "pointer" : "default",
    border: selected
      ? "2px solid var(--kaari-gold)"
      : isKaariTeedi
        ? "1px solid rgba(212, 175, 55, 0.72)"
        : "1px solid rgba(36, 13, 21, 0.22)",
    boxShadow: selected
      ? "0 18px 34px rgba(212, 175, 55, 0.34), 0 0 0 2px rgba(243, 217, 153, 0.45)"
      : hovered && !disabled
        ? "0 16px 28px rgba(10, 2, 5, 0.5)"
        : "0 10px 22px rgba(10, 2, 5, 0.42)",
    transform: `translateY(${liftY}px) rotate(${tilt}deg)`,
    transition: "transform 160ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 160ms ease, border-color 160ms ease, opacity 160ms ease",
    opacity: disabled ? 0.48 : 1,
    filter: disabled ? "saturate(0.65)" : "none",
    flexShrink: 0,
    position: "relative",
    overflow: "hidden",
    background: "linear-gradient(180deg, var(--kaari-cream) 0%, var(--kaari-ivory) 100%)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  };

  const innerContent = imgError ? (
    <span style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "2px" }}>
      <span
        style={{
          fontFamily: "var(--kaari-font-display)",
          fontSize: small ? "1rem" : "1.25rem",
          fontWeight: 700,
          color: isRed ? "#B53838" : "var(--kaari-ink)",
        }}
      >
        {rank}
      </span>
      <span
        style={{
          fontSize: small ? "1.15rem" : "1.5rem",
          color: isRed ? "#B53838" : "var(--kaari-ink)",
        }}
      >
        {SUIT_SYMBOLS[suit]}
      </span>
    </span>
  ) : (
    <>
      <img
        src={cardToImage(card)}
        alt={`${rank} of ${suit}`}
        onError={() => setImgError(true)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          borderRadius: "16px",
          pointerEvents: "none",
          display: "block",
        }}
      />
      {/* Thin inner gold hairline */}
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "3px",
          borderRadius: "14px",
          border: isKaariTeedi
            ? "1px solid rgba(212, 175, 55, 0.65)"
            : "1px solid rgba(212, 175, 55, 0.22)",
          boxShadow: isKaariTeedi ? "inset 0 0 18px rgba(212, 175, 55, 0.24)" : "none",
          pointerEvents: "none",
        }}
      />
    </>
  );

  if (!onClick) {
    return (
      <div className="kaari-card-enter kaari-paper-grain" style={baseStyle}>
        {innerContent}
      </div>
    );
  }

  return (
    <button
      type="button"
      className="kaari-card-enter kaari-paper-grain"
      aria-pressed={Boolean(selected)}
      aria-label={`${rank} of ${suit}${selected ? ", selected" : ""}${disabled ? ", unavailable" : ""}`}
      disabled={disabled}
      style={baseStyle}
      onClick={onClick}
      onMouseEnter={() => !disabled && setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {innerContent}
    </button>
  );
}
