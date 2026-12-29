/**
 * Lambang TAKAR versi kecil: panci dengan huruf T dari sendok dan grafik penjualan.
 * Gambarnya sama dengan public/favicon.svg; ubah keduanya bersamaan.
 * Logo lengkap dengan tulisannya ada di public/logo-takar.svg.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <circle cx="32" cy="6.5" r="4.25" fill="none" className="stroke-primary" strokeWidth="3.5" />
      <circle cx="32" cy="36" r="28" className="fill-primary" />
      <g fill="none" stroke="#fff" strokeLinecap="round">
        <path d="M12.5 33.5C23 33.5 32 26.5 42 24" strokeWidth="5.5" />
        <path d="M28.5 32V53" strokeWidth="6.5" />
      </g>
      <ellipse cx="46.5" cy="22.8" rx="7.2" ry="5.4" transform="rotate(-16 46.5 22.8)" fill="#fff" />
      <g className="fill-sun">
        <rect x="35.5" y="41" width="4.6" height="8.5" rx="1" />
        <rect x="41.7" y="37" width="4.6" height="12.5" rx="1" />
        <rect x="47.9" y="33" width="4.6" height="16.5" rx="1" />
      </g>
    </svg>
  );
}
