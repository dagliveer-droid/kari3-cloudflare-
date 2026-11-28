import { useState } from "react";
import { socket } from "../../socket";
import { initAudio, playUiSound } from "../../audio";
import PillButton from "../ui/PillButton";
import StatusBadge from "../ui/StatusBadge";

export default function BidOverlay({ state, roomCode, myId }) {
  const isMyTurn = state.currentBidder === myId && !state.paused;
  const minBid = (state.highestBid || 0) + 5;
  const maxBid = state.config?.totalPoints || 250;
  const [bidValue, setBidValue] = useState(minBid);
  const [submitting, setSubmitting] = useState(false);

  const bidderName = state.players?.find(player => player.id === state.currentBidder)?.name || "...";
  const highBidderName = state.players?.find(player => player.id === state.highestBidder)?.name;

  function placeBid() {
    if (submitting) return;
    setSubmitting(true);
    initAudio();
    playUiSound("bid");
    socket.emit("place_bid", { roomCode, bid: bidValue });
  }

  function passBid() {
    if (submitting) return;
    setSubmitting(true);
    initAudio();
    socket.emit("pass_bid", { roomCode });
  }

  return (
    <div
      className="kaari-surface kaari-fade-up"
      style={{
        position: "fixed",
        left: "max(0.75rem, calc((100vw - 1260px) / 2 + 0.75rem))",
        right: "max(0.75rem, calc((100vw - 1260px) / 2 + 0.75rem))",
        bottom: "1rem",
        zIndex: 80,
        borderRadius: "26px",
        padding: "0.9rem 1.2rem",
        borderColor: "rgba(212, 175, 55, 0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.9rem",
        flexWrap: "wrap",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: "0.65rem" }}>
        <div>
          <div style={{ fontSize: "0.68rem", color: "var(--kaari-muted)", textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 700 }}>
            High Bid
          </div>
          <div style={{ fontFamily: "var(--kaari-font-display)", fontSize: "1.8rem", color: "var(--kaari-gold)", fontWeight: 800, lineHeight: 1.1 }}>
            {state.highestBid > 0 ? state.highestBid : "—"}
          </div>
        </div>
        {highBidderName && (
          <span style={{ fontSize: "0.82rem", color: "var(--kaari-champagne)" }}>by {highBidderName}</span>
        )}
      </div>

      <StatusBadge
        tone={isMyTurn ? "terracotta" : "muted"}
        className={isMyTurn ? "kaari-turn-halo" : ""}
        style={{ padding: "0.42rem 0.9rem", fontSize: "0.82rem" }}
      >
        {isMyTurn ? "Your turn to bid" : `Waiting for ${bidderName}`}
      </StatusBadge>

      {isMyTurn && (
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
          <div
            style={{
              borderRadius: "999px",
              padding: "0.25rem 0.4rem",
              background: "rgba(28, 10, 16, 0.85)",
              border: "1px solid var(--kaari-gold-hairline)",
              display: "flex",
              alignItems: "center",
              gap: "0.35rem",
            }}
          >
            <button
              type="button"
              style={ctrlBtn}
              disabled={submitting}
              onClick={() => setBidValue(value => Math.max(minBid, value - 5))}
            >
              -5
            </button>
            <span style={{ minWidth: "54px", textAlign: "center", fontWeight: 800, color: "var(--kaari-ivory)" }}>
              {bidValue}
            </span>
            <button
              type="button"
              style={ctrlBtn}
              disabled={submitting}
              onClick={() => setBidValue(value => Math.min(maxBid, value + 5))}
            >
              +5
            </button>
          </div>
          <PillButton variant="gold" disabled={submitting} onClick={placeBid}>
            Bid {bidValue}
          </PillButton>
          <PillButton variant="secondary" disabled={submitting} onClick={passBid}>
            Pass
          </PillButton>
        </div>
      )}
    </div>
  );
}

const ctrlBtn = {
  width: "36px",
  height: "36px",
  borderRadius: "999px",
  border: "1px solid rgba(212, 175, 55, 0.3)",
  background: "rgba(45, 17, 27, 0.95)",
  color: "var(--kaari-champagne)",
  cursor: "pointer",
  fontWeight: 700,
};
