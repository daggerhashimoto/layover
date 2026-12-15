// Layover pictograms. A 24-unit grid with clipped corners, interrupted
// approach lines and solid registration marks for small-screen legibility.
type IconProps = { size?: number; className?: string; color?: string }

function symbol(lines: string, solids?: string) {
  return function Pictogram({ size = 20, className, color = 'currentColor' }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        focusable="false"
        className={className}
        stroke={color}
        strokeWidth="1.85"
        strokeLinecap="square"
        strokeLinejoin="bevel"
      >
        {lines && <path d={lines} />}
        {solids && <path d={solids} fill={color} fillRule="evenodd" stroke="none" />}
      </svg>
    )
  }
}

// Primary destinations: a runway, a scanning antenna and a delivery chute.
export const Airfield = symbol('M2 20 8 4h8l6 16M7 16h10M12 11V9M12 5V4', 'M10.6 18h2.8l.4 4h-3.6Z')
export const Sweep = symbol(
  'M19 10a7.4 7.4 0 1 1-5-5M12 12l8-9M2 12h2M12 19.5V22M20 12h2',
  'M9.6 12a2.4 2.4 0 1 1 4.8 0 2.4 2.4 0 1 1-4.8 0',
)
export const InboxTray = symbol(
  'M6.5 6H5l-3 8v6h20v-6l-3-8h-1.5M2 14h6l2 2h4l2-2h6M12 2v8.5m-3.2-3 3.2 3.2 3.2-3.2',
)
export const HelpIcon = symbol(
  'M8 2.5h8l5.5 5.5v8L16 21.5H8L2.5 16V8zM9 9a3.1 3.1 0 0 1 6.2.1c0 2-3.2 2.2-3.2 4.2',
  'M10.8 15.6h2.4V18h-2.4Z',
)
export const Market = symbol('M3 17V9m9 9V3m8 17V8', 'M1 7h4v7H1zm8-1h6v9H9zm8.5 5h5v6h-5z')
export const Search = symbol('M8 3h5l4.5 4.5V13L13 17.5H8L3 13V7.5ZM16 16l5.5 5.5M7.5 10V9l2-2')
export const Trend = symbol('M2.5 18.5 9 12l3.5 3.5L21 6m-6 0h6v6M3 11l4-4')
export const Passport = symbol('M6.5 4.5h14v16h-14L3 17V3l3.5 1.5Zm0 0v16M10 16h7M10 8h2m3 0h2')
export const Branch = symbol(
  'M3 20h2.5c6 0 6.5-15 12-15H21m-4-3 4 3-4 3M3 5h2.5c2 0 3 1.5 4 3.5m5 8C16 19 16 19 21 19m-4-3 4 3-4 3',
)

// Directions share the broken centerline of the runway.
export const ArrowRight = symbol('M2 12h1.7m4 0H21M14 5l7 7-7 7')
export const ArrowLeft = symbol('M22 12h-1.7m-4 0H3m7-7-7 7 7 7')
export const ArrowUpRight = symbol('m4 20 1.4-1.4m2.8-2.8L19.5 4.5M9 4.5h10.5V15')
export const ChevronRight = symbol('m9 5 7 7-7 7')
export const ChevronDown = symbol('m5 9 7 7 7-7')
export const ExternalLink = symbol('M9 4H3v16h14v-6m-7-1L20 3m-7 0h7v7')
export const Pointer = symbol('m4 3 4 17 4-6 7-2Z M13 14l6 7')
export const Check = symbol('m3 12 6.5 6.5L21 5.5')
export const X = symbol('M5 5l14 14M5 19 19 5')
export const Plus = symbol('M3 12h18M12 3v18')
export const Info = symbol('M5.5 5.5a9.2 9.2 0 1 1-1.9 2.7M12 11v6', 'M10.65 6.5h2.7v2.7h-2.7Z')
export const Caution = symbol('M10.5 3h3L22 18l-1 2H3l-1-2ZM12 9v3', 'M10.7 14.5h2.6v2.6h-2.6Z')
export const ClockFace = symbol('M12 3a9 9 0 1 1-8.8 7M12 7v5l4 2', 'M3 6h5v2H3zm3-3h4v2H6z')
export const AlarmClock = symbol('M4 14a8 8 0 1 1 16 0 8 8 0 0 1-16 0ZM12 10v4l3 1.5M3 6l4-3m10 0 4 3')
export const Play = symbol('', 'M5 2.5h2L22 12 7 21.5H5Z')
export const Pause = symbol('', 'M4 3h6v16l-2 2H4zm10 2 2-2h4v18h-6Z')
export const RefreshCw = symbol('M3 11a9 9 0 0 1 16-4l1 2m0-6v6h-6m7 4a9 9 0 0 1-16 4l-1-2m0 6v-6h6')
export const RotateCcw = symbol('m3 4 .1 6H9M4 9a8.5 8.5 0 1 1 .5 8')
export const LoaderCircle = symbol('M12 3a9 9 0 1 1-9 9M16 7a6 6 0 0 1 2 5', 'M2.5 7h2.6v2.6H2.5Z')
export const Bookmark = symbol('M5 3h11l3 3v15l-7-4-7 4zM9 7h5')
export const Bell = symbol('M5.5 16V9l3-4h7l3 4v7M12 2v3M10 21h4', 'M3 15h18l1 3H2zm6-7h2v4H9Z')
export const BellPlus = symbol(
  'M5.5 16V9l3-4H12M18.5 12v4M10 21h4M18 2v7M14.5 5.5h7',
  'M3 15h18l1 3H2zm6-7h2v4H9Z',
)
export const BellRing = symbol(
  'M6.5 16V9l2.8-4h5.4l2.8 4v7M10 21h4M2 9l2-5m18 5-2-5',
  'M4 15h16l1 3H3zm5.4-7h2v4h-2Z',
)
export const Radio = symbol(
  'M5 4a8 8 0 0 0 0 11M19 4a8 8 0 0 1 0 11M8 7a4 4 0 0 0 0 5m8-5a4 4 0 0 1 0 5M8 21l4-11 4 11m-6-3h4',
  'M9.7 7.3h4.6v4.5H9.7Z',
)
export const Tag = symbol('M5 21V7l4-4h6l4 4v14H5Zm4-5h6', 'M10.1 6.5h3.8v3h-3.8z')
export const Buyers = symbol('M4 7l2-3h4l2 3-2 4H6ZM2 20v-3l4-3h4l4 3v3M16 4h2l2 3-2 4h-2M17 14l4 3v3')
export const ShareArrow = symbol('M5 18v-2c0-6 3-9 9-9V3l8 7-8 7v-4c-5 0-7 1.5-9 5ZM2 21h8')
export const Download = symbol('M12 2v2m0 4v6m-5-4 5 5 5-5M3 15v6h18v-6', 'M2 6h2V9H2zM20 6h2v3h-2z')
export const Copy = symbol('M9 7h12v5l-2 2 2 2v5H9zM5 17H3V3h12M12 10h3')
export const ChainLink = symbol('M10 8l3-3a4.5 4.5 0 0 1 6 6l-3 3m-2 2-3 3a4.5 4.5 0 0 1-6-6l3-3m1 5 6-6')
export const Unlink = symbol('M12 6l1-1a4.5 4.5 0 0 1 6 6l-1 1m-6 6-1 1a4.5 4.5 0 0 1-6-6l1-1M4 4l16 16')
export const MailOpen = symbol('M2.5 10 6 7V3h12v4l3.5 3v11h-19ZM3 11l9 5 9-5M6 7v5m12-5v5M10 7h4')
export const Send = symbol('M6 8l16-5-5 17-4-7-7-5Zm7 5 5-6M2 15l4-1M5 21l4-4')
export const Remove = symbol('M3 6h18M9 3h6M5 6l2 15h10l2-15M10 10v6m4-6v6')
