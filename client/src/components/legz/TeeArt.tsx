/** Static tee silhouette. Pure SVG, no assets, safe for reduced motion and SSR. */
export function TeeArt({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 200 200" className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <defs>
        <linearGradient id="legz-tee-fab" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a261f" />
          <stop offset="1" stopColor="#14120f" />
        </linearGradient>
        <linearGradient id="legz-tee-gold" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8A6A1F" />
          <stop offset=".5" stopColor="#F0D58A" />
          <stop offset="1" stopColor="#8A6A1F" />
        </linearGradient>
      </defs>
      <path d="M70 28 L52 34 L20 58 L36 86 L54 76 L54 176 L146 176 L146 76 L164 86 L180 58 L148 34 L130 28 C124 40 112 46 100 46 C88 46 76 40 70 28 Z" fill="url(#legz-tee-fab)" stroke="#3a342a" strokeWidth="2" strokeLinejoin="round" />
      <path d="M70 28 C76 40 88 46 100 46 C112 46 124 40 130 28" fill="none" stroke="url(#legz-tee-gold)" strokeWidth="2.5" />
      <rect x="78" y="92" width="44" height="2" rx="1" fill="url(#legz-tee-gold)" opacity=".85" />
    </svg>
  );
}

export default TeeArt;
