// Plain inline SVG icons (generic shapes only; no product artwork).
import type { ReactNode, SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

const base = (props: IconProps) => ({
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  'aria-hidden': true,
  focusable: false,
  ...props,
})

export const TableIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="1.5" y="2.5" width="13" height="11" fill="none" stroke="currentColor" />
    <path d="M1.5 5.5h13M1.5 8.5h13M1.5 11h13M6 5.5v8" stroke="currentColor" fill="none" />
  </svg>
)

export const QueryIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="1.5" y="2.5" width="9" height="11" fill="none" stroke="currentColor" />
    <path d="M1.5 5.5h9M4.5 5.5v8" stroke="currentColor" fill="none" />
    <circle cx="11" cy="9" r="2.5" fill="var(--bg, #fff)" stroke="currentColor" />
    <path d="M12.8 10.8l2 2" stroke="currentColor" strokeWidth="1.5" />
  </svg>
)

export const RelationshipsIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="1" y="2" width="5" height="6" fill="none" stroke="currentColor" />
    <rect x="10" y="8" width="5" height="6" fill="none" stroke="currentColor" />
    <path d="M6 5h2v6h2" fill="none" stroke="currentColor" />
  </svg>
)

export const DesignIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="1.5" y="2.5" width="13" height="11" fill="none" stroke="currentColor" />
    <path d="M4 6h8M4 8.5h6M4 11h7" stroke="currentColor" />
  </svg>
)

export const ViewIcon = DesignIcon

export const KeyIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="5" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M8 8h7M12.5 8v2.5M14.5 8v2" stroke="currentColor" strokeWidth="1.5" />
  </svg>
)

export const InsertRowsIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M1.5 3.5h13M1.5 12.5h13" stroke="currentColor" fill="none" />
    <path d="M8 5.5v5M5.5 8h5" stroke="currentColor" strokeWidth="1.5" />
  </svg>
)

export const DeleteRowsIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M1.5 3.5h13M1.5 12.5h13" stroke="currentColor" fill="none" />
    <path d="M5.5 6l5 4M10.5 6l-5 4" stroke="currentColor" strokeWidth="1.5" />
  </svg>
)

export const CloseIcon = (p: IconProps) => (
  <svg {...base({ width: 10, height: 10, ...p })} viewBox="0 0 10 10">
    <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" strokeWidth="1.4" />
  </svg>
)

export const ChevronIcon = ({ open, ...p }: IconProps & { open: boolean }) => (
  <svg {...base({ width: 10, height: 10, ...p })} viewBox="0 0 10 10">
    <path d={open ? 'M1.5 3l3.5 4 3.5-4' : 'M3 1.5l4 3.5-4 3.5'} fill="none" stroke="currentColor" strokeWidth="1.4" />
  </svg>
)

const circle = (color: string, glyph: ReactNode) => (
  <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden focusable={false}>
    <circle cx="16" cy="16" r="14" fill={color} />
    {glyph}
  </svg>
)

export function DialogKindIcon({ kind }: { kind: 'info' | 'warning' | 'error' | 'question' }) {
  switch (kind) {
    case 'error':
      return circle('#c42b1c', <path d="M11 11l10 10M21 11L11 21" stroke="#fff" strokeWidth="3" />)
    case 'warning':
      return (
        <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden focusable={false}>
          <path d="M16 3l14 26H2z" fill="#f2c811" stroke="#8a6d00" />
          <path d="M16 11v9" stroke="#000" strokeWidth="3" />
          <circle cx="16" cy="24.5" r="1.8" fill="#000" />
        </svg>
      )
    case 'question':
      return circle(
        '#2b579a',
        <text x="16" y="22" textAnchor="middle" fontSize="18" fontWeight="bold" fill="#fff" fontFamily="sans-serif">
          ?
        </text>,
      )
    case 'info':
      return circle(
        '#2b579a',
        <text x="16" y="22.5" textAnchor="middle" fontSize="18" fontWeight="bold" fill="#fff" fontFamily="serif">
          i
        </text>,
      )
  }
}

export const FormIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="1.5" y="1.5" width="13" height="13" fill="none" stroke="currentColor" />
    <path d="M3.5 4.5h3M3.5 8h3M3.5 11.5h3" stroke="currentColor" />
    <rect x="7.5" y="3.5" width="5" height="2" fill="none" stroke="currentColor" />
    <rect x="7.5" y="7" width="5" height="2" fill="none" stroke="currentColor" />
    <rect x="7.5" y="10.5" width="5" height="2" fill="none" stroke="currentColor" />
  </svg>
)

export const ReportIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 1.5h6l3 3v10h-9z" fill="none" stroke="currentColor" />
    <path d="M9.5 1.5v3h3" fill="none" stroke="currentColor" />
    <path d="M5 7h6M5 9h6M5 11h4" stroke="currentColor" />
  </svg>
)

export const WizardIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2 14L11 5" stroke="currentColor" strokeWidth="1.5" />
    <path d="M11.5 1.5v2M11.5 6.5v2M8 5h2M13 5h2" stroke="currentColor" />
  </svg>
)
