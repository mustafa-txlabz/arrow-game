interface BrandMarkProps {
  size?: number;
  className?: string;
  showShadow?: boolean;
}

/**
 * Official Arrow Escape vector brand mark shared across Web Home Screen,
 * Splash Screen, Favicon, and Native app assets.
 */
export function BrandMark({
  size = 152,
  className = '',
  showShadow = true,
}: BrandMarkProps) {
  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={{
        width: size,
        height: size,
        filter: showShadow
          ? 'drop-shadow(0 18px 30px rgba(37, 137, 255, 0.28))'
          : undefined,
      }}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 512 512"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="ae-mark-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38A8FF" />
            <stop offset="52%" stopColor="#2589FF" />
            <stop offset="100%" stopColor="#195EEB" />
          </linearGradient>
          <radialGradient id="ae-mark-glow" cx="22%" cy="16%" r="72%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="ae-mark-mint" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#34DA9E" />
            <stop offset="100%" stopColor="#6EEEC0" />
          </linearGradient>
          <filter id="ae-mark-shadow" x="-15%" y="-15%" width="130%" height="140%">
            <feDropShadow
              dx="0"
              dy="10"
              stdDeviation="10"
              floodColor="#0F172A"
              floodOpacity="0.18"
            />
          </filter>
        </defs>

        {/* Radiant rounded-square app tile */}
        <rect x="24" y="24" width="464" height="464" rx="116" fill="url(#ae-mark-bg)" />
        <rect x="24" y="24" width="464" height="464" rx="116" fill="url(#ae-mark-glow)" />

        {/* Single crisp grid dot accent */}
        <circle cx="348" cy="256" r="11.5" fill="#FFFFFF" opacity="0.34" />

        {/* Interlocking escaping arrows (optically centered) */}
        <g transform="translate(-12, 2)" filter="url(#ae-mark-shadow)">
          <path
            d="M 254 256 L 254 312 A 50 50 0 0 0 304 362 L 340 362"
            stroke="url(#ae-mark-mint)"
            strokeWidth="46"
            strokeLinecap="round"
          />
          <path
            d="M 408 362 L 312 300 L 334 362 L 312 424 Z"
            fill="url(#ae-mark-mint)"
            stroke="url(#ae-mark-mint)"
            strokeWidth="11"
            strokeLinejoin="round"
          />

          <path
            d="M 148 366 L 148 196 A 50 50 0 0 1 198 146 L 340 146"
            stroke="#FFFFFF"
            strokeWidth="46"
            strokeLinecap="round"
          />
          <path
            d="M 408 146 L 312 84 L 334 146 L 312 208 Z"
            fill="#FFFFFF"
            stroke="#FFFFFF"
            strokeWidth="11"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </div>
  );
}
