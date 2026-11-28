import StatusBadge from "./StatusBadge";

export default function PlayerBadge({
  name,
  isSelf = false,
  isHost = false,
  connected = true,
  isActive = false,
  isBidder = false,
  partnerText = null,
  score = null,
  compact = false,
  actions = null,
}) {
  return (
    <div
      className={`kaari-fade-up ${isActive ? "kaari-turn-halo" : ""}`}
      style={{
        display: "flex",
        flexDirection: compact ? "column" : "row",
        alignItems: "center",
        justifyContent: compact ? "center" : "space-between",
        gap: compact ? "0.35rem" : "0.75rem",
        padding: compact ? "0.65rem 0.85rem" : "0.85rem 1rem",
        borderRadius: "20px",
        minWidth: compact ? "116px" : undefined,
        maxWidth: compact ? "156px" : undefined,
        background: isSelf
          ? "linear-gradient(155deg, rgba(68, 25, 40, 0.95), rgba(45, 17, 27, 0.96))"
          : "linear-gradient(155deg, rgba(45, 17, 27, 0.92), rgba(28, 10, 16, 0.95))",
        border: isActive
          ? "1px solid var(--kaari-terracotta)"
          : isSelf
            ? "1px solid rgba(212, 175, 55, 0.5)"
            : "1px solid rgba(212, 175, 55, 0.22)",
        boxShadow: "0 10px 24px rgba(8, 2, 4, 0.42)",
        opacity: connected ? 1 : 0.65,
        textAlign: compact ? "center" : "left",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", minWidth: 0 }}>
        <span
          aria-hidden="true"
          style={{
            width: "9px",
            height: "9px",
            borderRadius: "50%",
            flexShrink: 0,
            background: connected ? "var(--kaari-emerald)" : "var(--kaari-terracotta)",
            boxShadow: connected
              ? "0 0 0 4px rgba(111, 168, 132, 0.2)"
              : "0 0 0 4px rgba(224, 109, 83, 0.2)",
          }}
        />
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontWeight: 700,
              fontSize: compact ? "0.88rem" : "0.95rem",
              color: "var(--kaari-ivory)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              maxWidth: compact ? "118px" : "220px",
            }}
            title={name}
          >
            {isHost ? `★ ${name}` : name}
          </div>
          {score !== null && (
            <div style={{ fontSize: "0.76rem", color: "var(--kaari-champagne)", fontWeight: 600 }}>
              {score} pts
            </div>
          )}
          {!compact && (
            <div style={{ fontSize: "0.75rem", color: "var(--kaari-muted)" }}>
              {connected ? (isSelf ? "You · Online" : "Online") : "Offline"}
            </div>
          )}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          gap: "0.35rem",
          flexWrap: "wrap",
          justifyContent: compact ? "center" : "flex-end",
          alignItems: "center",
        }}
      >
        {!connected && <StatusBadge tone="terracotta">Offline</StatusBadge>}
        {isActive && <StatusBadge tone="terracotta">Turn</StatusBadge>}
        {isHost && !compact && <StatusBadge tone="gold">★ Host</StatusBadge>}
        {isBidder && <StatusBadge tone="gold">Bidder</StatusBadge>}
        {partnerText && <StatusBadge tone="emerald">{partnerText}</StatusBadge>}
        {actions}
      </div>
    </div>
  );
}
