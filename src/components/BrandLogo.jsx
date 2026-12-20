import React from 'react';

export default function BrandLogo({ branding, size = 44 }) {
  const name = branding?.brandName || 'XDP Mail';
  const badge = String(branding?.brandBadge || 'SH').slice(0, 6);
  const color = /^#[0-9a-fA-F]{3,8}$/.test(branding?.brandColor || '') ? branding.brandColor : '#4f46e5';
  const logoUrl = branding?.brandLogoUrl || '';

  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={`Logo ${name}`}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-xl object-contain shadow-md"
      />
    );
  }

  const fontSize = badge.length >= 4 ? 14 : badge.length === 3 ? 18 : 22;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-label={`Logo ${name}`}
      className="shrink-0 rounded-xl shadow-md"
    >
      <rect width="64" height="64" rx="14" fill={color} />
      <text
        x="32"
        y="42"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontSize={fontSize}
        fontWeight="700"
        fill="white"
        textAnchor="middle"
        letterSpacing="-0.5"
      >
        {badge}
      </text>
    </svg>
  );
}
