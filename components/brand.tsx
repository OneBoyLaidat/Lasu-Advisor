import Link from 'next/link';

type BrandSize = 'sm' | 'md' | 'lg';

type BrandProps = {
  compact?: boolean;
  size?: BrandSize;
  href?: string;
  showTagline?: boolean;
};

export function BrandLogoMark({
  size = 42,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`brand-mark ${className}`.trim()}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 120 120"
        fill="none"
        role="img"
        aria-label="LASU Advisor logo mark"
      >
        {/* Mortarboard cap outline */}
        <path
          d="M60 11 L96 25 L60 39 L24 25 Z"
          stroke="var(--brand)"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path
          d="M41 32 V42.5 Q60 35.5 79 42.5 V32"
          stroke="var(--brand)"
          strokeWidth="2.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Tassel */}
        <path
          d="M31 27.8 V40.5"
          stroke="var(--brand)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle
          cx="31"
          cy="43.3"
          r="2.3"
          stroke="var(--brand)"
          strokeWidth="2.3"
        />
        <path
          d="M31 46 L27.5 54.5 H34.5 Z"
          stroke="var(--brand)"
          strokeWidth="2.3"
          strokeLinejoin="round"
        />

        {/* Embracing dual-tone circular arcs */}
        <path
          d="M23.5 59 A37 37 0 0 0 75.6 96.5"
          stroke="var(--brand)"
          strokeWidth="3.8"
          strokeLinecap="round"
        />
        <path
          d="M53 102 A40 40 0 0 0 97.5 49"
          stroke="var(--brand)"
          strokeWidth="3.8"
          strokeLinecap="round"
        />

        {/* Scholar figure outline */}
        <circle
          cx="43"
          cy="54"
          r="4.8"
          stroke="var(--brand)"
          strokeWidth="2.8"
        />
        <path
          d="M30 57 Q39 63 42.5 85 Q46 66 63.5 49.5 Q49 59 43 64 Q37.5 59 30 57 Z"
          stroke="var(--brand)"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />

        {/* Ascending growth bars */}
        <rect
          x="53"
          y="79"
          width="6"
          height="10"
          rx="1.4"
          stroke="var(--brand)"
          strokeWidth="2.5"
        />
        <rect
          x="61.5"
          y="73"
          width="6"
          height="16"
          rx="1.4"
          stroke="var(--brand)"
          strokeWidth="2.5"
        />
        <rect
          x="70"
          y="66"
          width="6"
          height="23"
          rx="1.4"
          stroke="var(--brand)"
          strokeWidth="2.5"
        />
        <rect
          x="78.5"
          y="58"
          width="6"
          height="31"
          rx="1.4"
          stroke="var(--brand)"
          strokeWidth="2.5"
        />

        {/* Upward growth arrow */}
        <path
          d="M50 74 Q69 65 84 44"
          stroke="var(--brand)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M79 44 L88.5 38.5 L87 49.5 Z"
          stroke="var(--brand)"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export const BrandCrest = BrandLogoMark;

export function BrandTagline({ className = '' }: { className?: string }) {
  return (
    <div className={`brand-tagline ${className}`.trim()}>
      <span className="brand-tagline-rule" aria-hidden="true" />
      <span className="brand-tagline-words">
        <span className="tag-track">TRACK.</span>{' '}
        <span className="tag-analyze">ANALYZE.</span>{' '}
        <span className="tag-advise">ADVISE.</span>
      </span>
      <span className="brand-tagline-rule" aria-hidden="true" />
    </div>
  );
}

export function BrandLockup({
  size = 64,
  align = 'center',
}: {
  size?: number;
  align?: 'center' | 'left';
}) {
  return (
    <div className={`brand-lockup brand-lockup-${align}`}>
      <BrandLogoMark size={size} />
      <div className="brand-lockup-wordmark">
        <strong>LASU</strong> <span>Advisor</span>
      </div>
      <BrandTagline />
    </div>
  );
}

export function Brand({
  compact = false,
  size = 'md',
  href,
  showTagline = true,
}: BrandProps) {
  const px = size === 'lg' ? 48 : size === 'sm' ? 36 : 42;

  const inner = (
    <>
      <BrandLogoMark size={px} />
      <span className={compact ? 'sr-only' : 'brand-text'}>
        <span className="brand-wordmark">
          <strong>LASU</strong> <span>Advisor</span>
        </span>
        {showTagline ? (
          <span className="brand-sub-tagline">
            <span className="tag-track">Track.</span>{' '}
            <span className="tag-analyze">Analyze.</span>{' '}
            <span className="tag-advise">Advise.</span>
          </span>
        ) : null}
      </span>
    </>
  );

  if (href) {
    return (
      <Link href={href} className={`brand brand-${size}`}>
        {inner}
      </Link>
    );
  }

  return <div className={`brand brand-${size}`}>{inner}</div>;
}
