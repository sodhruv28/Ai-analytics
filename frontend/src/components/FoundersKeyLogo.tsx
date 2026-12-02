import React from "react";

interface FoundersKeyLogoProps {
  size?: "sm" | "md" | "lg";
  variant?: "mark" | "full";
  className?: string;
}

const MARK_SIZE_CLASSES: Record<"sm" | "md" | "lg", string> = {
  sm: "w-7 h-7",
  md: "w-9 h-9",
  lg: "w-11 h-11",
};

const LOCKUP_MARK_SIZES: Record<"sm" | "md" | "lg", string> = {
  sm: "w-6 h-7",
  md: "w-7 h-9",
  lg: "w-9 h-11",
};

const FKeyMarkPaths: React.FC = () => (
  <>
    <path
      d="M7.5 0.5H29.2C30.8 0.5 31.8 1.5 31.8 3.1V8.0C31.8 9.6 30.8 10.6 29.2 10.6H6.2C3.4 10.6 1.6 12.6 0.4 16.0C0.3 16.2 0.1 16.1 0.1 15.8C0.2 8.2 1.8 0.8 7.5 0.5Z"
      fill="#004B47"
    />
    <path
      d="M6.6 16.2H23.0C24.1 16.2 24.8 16.9 24.8 18.0V24.4C24.8 25.2 24.2 25.7 23.4 25.7H20.8V22.8H16.8V25.7H13.8V23.7H10.8V25.7H6.2C3.2 25.7 1.2 30.4 0.3 38.6C0.2 38.8 0.1 38.7 0.1 38.4C0.1 27.6 1.2 17.8 6.6 16.2Z"
      fill="#DA9626"
    />
  </>
);

export const FoundersKeyLogo: React.FC<FoundersKeyLogoProps> = ({
  size = "md",
  variant = "mark",
  className = "",
}) => {
  if (variant === "full") {
    return (
      <div
        className={`inline-flex items-center gap-2.5 select-none ${className}`.trim()}
        aria-label="Founders Key"
      >
        <svg
          viewBox="0 0 33 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={`${LOCKUP_MARK_SIZES[size]} shrink-0`}
        >
          <FKeyMarkPaths />
        </svg>
        <div className="flex flex-col text-left leading-[1.05] text-[#004B47]">
          <span
            className={`font-extrabold uppercase tracking-[0.18em] ${
              size === "lg" ? "text-[17px]" : size === "sm" ? "text-[12px]" : "text-[14px]"
            }`}
          >
            Founders
          </span>
          <span
            className={`font-extrabold uppercase tracking-[0.22em] ${
              size === "lg" ? "text-[16px]" : size === "sm" ? "text-[11px]" : "text-[13px]"
            }`}
          >
            Key
          </span>
        </div>
      </div>
    );
  }

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${MARK_SIZE_CLASSES[size]} shrink-0 ${className}`.trim()}
      aria-label="Founders Key logo"
    >
      <rect x="1" y="1" width="62" height="62" rx="16" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="2" />
      <g transform="translate(14.5, 10.5) scale(1.1)">
        <FKeyMarkPaths />
      </g>
    </svg>
  );
};
