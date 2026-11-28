export default function PillButton({
  variant = "gold",
  className = "",
  style,
  children,
  type = "button",
  ...props
}) {
  const variantClass = {
    gold: "kaari-btn-gold",
    secondary: "kaari-btn-secondary",
    danger: "kaari-btn-danger",
    ghost: "kaari-btn-ghost",
  }[variant] || "kaari-btn-secondary";

  return (
    <button
      type={type}
      className={`kaari-btn ${variantClass} ${className}`.trim()}
      style={style}
      {...props}
    >
      {children}
    </button>
  );
}
