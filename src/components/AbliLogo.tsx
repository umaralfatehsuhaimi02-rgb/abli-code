import React from 'react';

export function AbliLogo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" style={{ flexShrink: 0, display: 'block' }} aria-hidden="true">
      <rect x="2" y="2" width="60" height="60" rx="16" fill="#0b0b0f" stroke="#2c2c36" strokeWidth="2" />
      <path d="M21 47L32 17L43 47" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="39" r="4.2" fill="#ff2a43" />
    </svg>
  );
}
