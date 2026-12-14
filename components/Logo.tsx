export function Logo({
  className = "h-6 w-6",
  animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 384 384"
      className={`${className} ${animated ? "logo-anim" : ""}`}
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="46" y="46" width="98" height="98" />
      <rect x="240" y="46" width="98" height="98" />
      <rect x="46" y="240" width="98" height="98" />
      <rect x="240" y="240" width="98" height="98" />
      <rect x="143" y="143" width="98" height="98" opacity="0.5" />
    </svg>
  );
}
