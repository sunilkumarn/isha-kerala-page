export function Logo() {
  return (
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <defs>
        <linearGradient id="schlg" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFFFFF" /><stop offset=".55" stopColor="#A9C8FF" /><stop offset="1" stopColor="#7DB3FF" stopOpacity=".35" /></linearGradient>
        <clipPath id="schlc"><circle cx="24" cy="24" r="22" /></clipPath>
      </defs>
      <circle cx="24" cy="24" r="22" fill="#12326B" />
      <g clipPath="url(#schlc)"><path d="M37 8 L2 28 L12 48 L26 48 Z" fill="url(#schlg)" /></g>
      <circle cx="24" cy="24" r="22" fill="none" stroke="#A9C8FF" strokeWidth="1.8" />
      <circle cx="37" cy="10" r="3.8" fill="#FFFFFF" />
    </svg>
  );
}
