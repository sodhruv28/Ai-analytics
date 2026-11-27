export function TactiqsLogo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dim =
    size === "sm" ? "h-7 w-7" : size === "lg" ? "h-11 w-11" : "h-9 w-9";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={`${dim} shrink-0 drop-shadow-xs`}
      aria-label="Tactiqs logo"
    >
      <defs>
        <linearGradient
          id="tactiqsLogoGrad"
          x1="6"
          y1="6"
          x2="58"
          y2="58"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#6366F1" />
          <stop offset="55%" stopColor="#5B5CE6" />
          <stop offset="100%" stopColor="#3730A3" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#tactiqsLogoGrad)" />
      <rect x="15" y="16" width="26" height="7" rx="3.5" fill="#FFFFFF" />
      <rect x="28.5" y="21" width="7" height="27" rx="3.5" fill="#FFFFFF" />
      <rect
        x="17"
        y="34"
        width="6.5"
        height="14"
        rx="3.25"
        fill="#FFFFFF"
        fillOpacity="0.55"
      />
      <rect
        x="40.5"
        y="29"
        width="6.5"
        height="19"
        rx="3.25"
        fill="#FFFFFF"
        fillOpacity="0.78"
      />
      <circle cx="46.5" cy="19.5" r="4" fill="#34D399" />
    </svg>
  );
}
