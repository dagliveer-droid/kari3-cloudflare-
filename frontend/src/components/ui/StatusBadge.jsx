const TONES = {
  gold: {
    background: "rgba(212, 175, 55, 0.18)",
    color: "var(--kaari-champagne)",
    border: "1px solid rgba(212, 175, 55, 0.4)",
  },
  terracotta: {
    background: "rgba(224, 109, 83, 0.2)",
    color: "#FFB3A2",
    border: "1px solid rgba(224, 109, 83, 0.45)",
  },
  emerald: {
    background: "rgba(111, 168, 132, 0.18)",
    color: "#A7DFBA",
    border: "1px solid rgba(111, 168, 132, 0.4)",
  },
  muted: {
    background: "rgba(250, 244, 234, 0.08)",
    color: "var(--kaari-muted)",
    border: "1px solid rgba(250, 244, 234, 0.14)",
  },
};

export default function StatusBadge({ tone = "muted", children, style, className = "" }) {
  const toneStyle = TONES[tone] || TONES.muted;
  return (
    <span className={`kaari-badge ${className}`.trim()} style={{ ...toneStyle, ...style }}>
      {children}
    </span>
  );
}
