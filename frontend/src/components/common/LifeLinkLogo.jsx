import React from 'react';

/**
 * Shared LifeLink AI official branding logo component.
 * Preserves original aspect ratio, colours, and plain white background with no circular clip/border.
 */
export function LifeLinkLogo({ size = 36, style = {}, className = '' }) {
  const pad = Math.max(2, Math.round(size * 0.06));
  const radius = Math.max(6, Math.round(size * 0.14));
  return (
    <img
      src="/lifelink-logo.png"
      alt="LifeLink AI"
      className={className}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        backgroundColor: '#ffffff',
        padding: pad,
        borderRadius: radius,
        display: 'inline-block',
        verticalAlign: 'middle',
        flexShrink: 0,
        ...style
      }}
    />
  );
}
