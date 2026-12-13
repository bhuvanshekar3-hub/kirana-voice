export function KiranaLogo({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      {/* Ink-Black Rounded Squircle Container */}
      <rect x="2" y="2" width="44" height="44" rx="13" fill="#111318" />
      <rect x="3" y="3" width="42" height="42" rx="12" stroke="#C1EC64" strokeWidth="1.5" strokeOpacity="0.45" />

      {/* Storefront Awning Roof in Electric Lime */}
      <path
        d="M11 16.5C11 14.567 12.567 13 14.5 13H33.5C35.433 13 37 14.567 37 16.5V18.5C37 20.1569 35.6569 21.5 34 21.5C32.3431 21.5 31 20.1569 31 18.5C31 20.1569 29.6569 21.5 28 21.5C26.3431 21.5 25 20.1569 25 18.5C25 20.1569 23.6569 21.5 22 21.5C20.3431 21.5 19 20.1569 19 18.5C19 20.1569 17.6569 21.5 16 21.5C14.3431 21.5 13 20.1569 13 18.5V16.5H11Z"
        fill="#C1EC64"
      />

      {/* Voice Equalizer Bars + Rupee Stem */}
      <rect x="14" y="27" width="3" height="7" rx="1.5" fill="#C1EC64" />
      <rect x="19.5" y="24.5" width="3" height="11.5" rx="1.5" fill="#FFFFFF" />
      <rect x="25" y="26" width="3" height="9" rx="1.5" fill="#C1EC64" />

      {/* Crisp Rupee (₹) Accent on the Right */}
      <path
        d="M31 25.5H36.5M31 28.5H36.5M31 25.5C33.2 25.5 34.5 26.6 34.5 28.2C34.5 29.8 33.2 30.8 31 30.8L35.8 35.5"
        stroke="#C1EC64"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}