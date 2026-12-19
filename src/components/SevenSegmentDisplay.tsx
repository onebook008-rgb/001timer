import React, { useMemo } from 'react';

interface SevenSegmentDisplayProps {
  minutes: number;
  seconds: number;
  centiseconds: number;
  onToggle?: () => void;
  onReset?: () => void;
}

type SegmentId = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g';

// Classic chamfered 7-segment polygon coordinates in a 100 x 170 unskewed box
const SEGMENT_POLYGONS: Record<SegmentId, string> = {
  a: '10,0 90,0 93,3 82,15.5 18,15.5 7,3',
  b: '100,10 96,6 84.5,18 84.5,74.5 94,83 100,77',
  c: '100,160 96,164 84.5,152 84.5,95.5 94,87 100,93',
  d: '10,170 90,170 93,167 82,154.5 18,154.5 7,167',
  e: '0,160 4,164 15.5,152 15.5,95.5 6,87 0,93',
  f: '0,10 4,6 15.5,18 15.5,74.5 6,83 0,77',
  g: '9,85 17.5,77.25 82.5,77.25 91,85 82.5,92.75 17.5,92.75',
};

const ALL_SEGMENTS: SegmentId[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

const DIGIT_SEGMENTS: Record<string, Record<SegmentId, boolean>> = {
  '0': { a: true, b: true, c: true, d: true, e: true, f: true, g: false },
  '1': { a: false, b: true, c: true, d: false, e: false, f: false, g: false },
  '2': { a: true, b: true, c: false, d: true, e: true, f: false, g: true },
  '3': { a: true, b: true, c: true, d: true, e: false, f: false, g: true },
  '4': { a: false, b: true, c: true, d: false, e: false, f: true, g: true },
  '5': { a: true, b: false, c: true, d: true, e: false, f: true, g: true },
  '6': { a: true, b: false, c: true, d: true, e: true, f: true, g: true },
  '7': { a: true, b: true, c: true, d: false, e: false, f: false, g: false },
  '8': { a: true, b: true, c: true, d: true, e: true, f: true, g: true },
  '9': { a: true, b: true, c: true, d: true, e: false, f: true, g: true },
};

const DIGIT_SCALE = 1.08; // 100x170 -> 108x183.6
const DIGIT_X_OFFSETS = [-462, -318, -126, 18, 210, 354];
const COLON_X_OFFSETS = [-168, 168];
const COLON_Y_OFFSET = 37;
const COLON_RADIUS = 7.4;

function pad2(n: number): string {
  return String(Math.max(0, Math.min(99, Math.floor(n)))).padStart(2, '0');
}

export const SevenSegmentDisplay: React.FC<SevenSegmentDisplayProps> = ({
  minutes,
  seconds,
  centiseconds,
  onToggle,
  onReset,
}) => {
  const digits = useMemo(() => {
    const mm = pad2(minutes);
    const ss = pad2(seconds);
    const cc = pad2(centiseconds);
    return [mm[0], mm[1], ss[0], ss[1], cc[0], cc[1]];
  }, [minutes, seconds, centiseconds]);

  const formattedTime = `${digits[0]}${digits[1]}:${digits[2]}${digits[3]}:${digits[4]}${digits[5]}`;

  return (
    <div
      role="timer"
      aria-label={`Stopwatch ${formattedTime}`}
      onClick={onToggle}
      onDoubleClick={onReset}
      className={`relative w-full max-w-[1160px] select-none focus:outline-none ${
        onToggle ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      <svg
        viewBox="0 0 1080 300"
        className="block h-auto w-full drop-shadow-[0_28px_60px_rgba(0,0,0,0.92)]"
        aria-hidden="true"
      >
        <defs>
          {/* Outer anodized aluminum / matte dark housing gradient */}
          <linearGradient id="bezelOuterGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#262423" />
            <stop offset="6%" stopColor="#171615" />
            <stop offset="94%" stopColor="#121111" />
            <stop offset="100%" stopColor="#1a1918" />
          </linearGradient>

          {/* Inner chamfered bezel shadow */}
          <linearGradient id="bezelInnerGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0a0909" />
            <stop offset="100%" stopColor="#151414" />
          </linearGradient>

          {/* Deep smoked acrylic glass base */}
          <linearGradient id="screenGlassGrad" x1="0.1" y1="0" x2="0.9" y2="1">
            <stop offset="0%" stopColor="#0b0a0a" />
            <stop offset="45%" stopColor="#070606" />
            <stop offset="100%" stopColor="#050404" />
          </linearGradient>

          {/* Subtle ambient dark-glass studio sheen */}
          <linearGradient id="acrylicSheen" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.038" />
            <stop offset="38%" stopColor="#ffffff" stopOpacity="0.012" />
            <stop offset="62%" stopColor="#000000" stopOpacity="0" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.015" />
          </linearGradient>

          {/* Faint internal red LED scatter across the dark glass */}
          <radialGradient id="redAmbientGlow" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#420503" stopOpacity="0.34" />
            <stop offset="65%" stopColor="#1f0201" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#050404" stopOpacity="0" />
          </radialGradient>

          {/* Vivid LED segment core gradient */}
          <linearGradient id="ledSegmentCore" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff2917" />
            <stop offset="50%" stopColor="#ff190d" />
            <stop offset="100%" stopColor="#f51208" />
          </linearGradient>

          {/* Two-stage physical LED optical bloom filter */}
          <filter
            id="ledOpticalBloom"
            filterUnits="userSpaceOnUse"
            x="-40"
            y="-40"
            width="1160"
            height="380"
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation="6.5" result="wideBlur" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="2.1" result="tightBlur" />
            <feMerge>
              <feMergeNode in="wideBlur" />
              <feMergeNode in="tightBlur" />
            </feMerge>
          </filter>

          {/* Slight diffuser softening on the physical LED segment edges */}
          <filter
            id="ledCoreCrisp"
            filterUnits="userSpaceOnUse"
            x="-40"
            y="-40"
            width="1160"
            height="380"
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation="0.45" result="softEdge" />
            <feMerge>
              <feMergeNode in="softEdge" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <clipPath id="screenClip">
            <rect x="14" y="12" width="1052" height="276" rx="2" />
          </clipPath>
        </defs>

        {/* Outer metallic housing */}
        <rect
          x="0"
          y="0"
          width="1080"
          height="300"
          rx="4"
          fill="url(#bezelOuterGrad)"
        />
        {/* Subtle top rim specular highlight */}
        <line
          x1="4"
          y1="1"
          x2="1076"
          y2="1"
          stroke="#32302e"
          strokeWidth="1"
          opacity="0.7"
        />

        {/* Recessed bezel lip */}
        <rect
          x="10"
          y="8"
          width="1060"
          height="284"
          rx="2.5"
          fill="url(#bezelInnerGrad)"
        />

        {/* Inner dark acrylic display screen */}
        <g clipPath="url(#screenClip)">
          <rect
            x="14"
            y="12"
            width="1052"
            height="276"
            fill="url(#screenGlassGrad)"
          />
          <rect
            x="14"
            y="12"
            width="1052"
            height="276"
            fill="url(#redAmbientGlow)"
          />

          {/* Unlit ghost matrix (extremely subtle behind dark smoked acrylic) */}
          <g transform="translate(540, 150) skewX(-10.5)">
            {DIGIT_X_OFFSETS.map((xPos, idx) => (
              <g
                key={`ghost-${idx}`}
                transform={`translate(${xPos}, -91.8) scale(${DIGIT_SCALE})`}
              >
                {ALL_SEGMENTS.map((seg) => (
                  <polygon
                    key={seg}
                    points={SEGMENT_POLYGONS[seg]}
                    fill="#220505"
                    opacity="0.16"
                  />
                ))}
              </g>
            ))}
          </g>

          {/* Pass 1: Soft optical LED bloom onto acrylic */}
          <g filter="url(#ledOpticalBloom)" opacity="0.62">
            <g transform="translate(540, 150) skewX(-10.5)">
              {digits.map((char, idx) => {
                const active = DIGIT_SEGMENTS[char] ?? DIGIT_SEGMENTS['0'];
                return (
                  <g
                    key={`bloom-${idx}`}
                    transform={`translate(${DIGIT_X_OFFSETS[idx]}, -91.8) scale(${DIGIT_SCALE})`}
                  >
                    {ALL_SEGMENTS.map((seg) =>
                      active[seg] ? (
                        <polygon
                          key={seg}
                          points={SEGMENT_POLYGONS[seg]}
                          fill="#ff1105"
                        />
                      ) : null
                    )}
                  </g>
                );
              })}
              {COLON_X_OFFSETS.map((cx, idx) => (
                <g key={`colon-bloom-${idx}`}>
                  <circle cx={cx} cy={-COLON_Y_OFFSET} r={COLON_RADIUS} fill="#ff1105" />
                  <circle cx={cx} cy={COLON_Y_OFFSET} r={COLON_RADIUS} fill="#ff1105" />
                </g>
              ))}
            </g>
          </g>

          {/* Pass 2: Sharp vivid lit LED segments & colons */}
          <g filter="url(#ledCoreCrisp)">
            <g transform="translate(540, 150) skewX(-10.5)">
              {digits.map((char, idx) => {
                const active = DIGIT_SEGMENTS[char] ?? DIGIT_SEGMENTS['0'];
                return (
                  <g
                    key={`lit-${idx}`}
                    transform={`translate(${DIGIT_X_OFFSETS[idx]}, -91.8) scale(${DIGIT_SCALE})`}
                  >
                    {ALL_SEGMENTS.map((seg) =>
                      active[seg] ? (
                        <polygon
                          key={seg}
                          points={SEGMENT_POLYGONS[seg]}
                          fill="url(#ledSegmentCore)"
                        />
                      ) : null
                    )}
                  </g>
                );
              })}
              {COLON_X_OFFSETS.map((cx, idx) => (
                <g key={`colon-lit-${idx}`}>
                  <circle
                    cx={cx}
                    cy={-COLON_Y_OFFSET}
                    r={COLON_RADIUS}
                    fill="url(#ledSegmentCore)"
                  />
                  <circle
                    cx={cx}
                    cy={COLON_Y_OFFSET}
                    r={COLON_RADIUS}
                    fill="url(#ledSegmentCore)"
                  />
                </g>
              ))}
            </g>
          </g>

          {/* Smoked acrylic glass subtle sheen overlay */}
          <path
            d="M 14 12 L 1066 12 L 1066 165 Q 540 120 14 210 Z"
            fill="url(#acrylicSheen)"
            pointerEvents="none"
          />
        </g>
      </svg>
    </div>
  );
};
