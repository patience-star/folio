import { useId } from 'react';

interface BrandIconProps {
  size?: number;
  className?: string;
}

/** Folio Official Icon C (Monolith F) */
export function BrandIcon({ size = 28, className = '' }: BrandIconProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `folioBg-${uid}`;
  const topId = `folioTop-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F2F3F5" />
          <stop offset="100%" stopColor="#DFE2E7" />
        </linearGradient>
        <linearGradient id={topId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#232327" />
          <stop offset="100%" stopColor="#111114" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="115" fill={`url(#${bgId})`} />
      <rect x="136" y="112" width="76" height="288" rx="22" fill="#18181B" />
      <path
        d="M158 112 H356 C370 112 378 128 369 139 L330 186 C326 191 320 194 313 194 H136 V134 C136 121.8 145.8 112 158 112 Z"
        fill={`url(#${topId})`}
      />
      <path d="M212 112 V194" stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="2" />
      <rect x="228" y="228" width="128" height="66" rx="20" fill="#FFFFFF" />
      <circle cx="264" cy="364" r="24" fill="#A1A1AA" opacity="0.55" />
    </svg>
  );
}
