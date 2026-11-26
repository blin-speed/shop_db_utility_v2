function Svg({ children, size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function IconBack() {
  return <Svg><path d="M19 12H5" /><path d="M11 6l-6 6 6 6" /></Svg>;
}
export function IconHome() {
  return <Svg><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /></Svg>;
}
export function IconSun() {
  return <Svg><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></Svg>;
}
export function IconMoon() {
  return <Svg><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 7.5 7.5 0 1 0 20 14.5Z" /></Svg>;
}
export function IconMore() {
  return <Svg><circle cx="12" cy="5" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="12" cy="19" r="1.2" /></Svg>;
}
export function IconPlus() {
  return <Svg><path d="M12 5v14M5 12h14" /></Svg>;
}
export function IconSearch() {
  return <Svg><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></Svg>;
}
export function IconCheck() {
  return <Svg><path d="M5 13l4 4L19 7" /></Svg>;
}
export function IconClose() {
  return <Svg><path d="M6 6l12 12M18 6L6 18" /></Svg>;
}
export function IconLock() {
  return <Svg><rect x="5" y="11" width="14" height="9" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>;
}
export function IconShare() {
  return <Svg><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M8.3 10.9l7.4-4.8M8.3 13.1l7.4 4.8" /></Svg>;
}
export function IconWhatsApp() {
  return <Svg><path d="M4 20l1.5-4.5A8 8 0 1 1 8.5 18.5L4 20Z" /><path d="M9.5 9.5c1 2.5 2.5 4 5 5" /></Svg>;
}
export function IconEdit() {
  return <Svg><path d="M4 20h4l11-11-4-4L4 16v4Z" /></Svg>;
}
export function IconTrash() {
  return <Svg><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></Svg>;
}
export function IconUndo() {
  return <Svg><path d="M9 14L4 9l5-5" /><path d="M4 9h10a5 5 0 0 1 0 10h-2" /></Svg>;
}
export function IconPrint() {
  return <Svg><path d="M6 9V4h12v5" /><rect x="4" y="9" width="16" height="7" /><rect x="6" y="14" width="12" height="6" /></Svg>;
}
export function IconSync() {
  return <Svg><path d="M4 11a8 8 0 0 1 13.5-5.5L20 8M20 4v4h-4" /><path d="M20 13a8 8 0 0 1-13.5 5.5L4 16M4 20v-4h4" /></Svg>;
}
export function IconWarning() {
  return <Svg><path d="M12 3L2 20h20L12 3Z" /><path d="M12 9v5M12 17v.5" /></Svg>;
}
export function IconChevronDown() {
  return <Svg><path d="M6 9l6 6 6-6" /></Svg>;
}
export function IconChevronUp() {
  return <Svg><path d="M6 15l6-6 6 6" /></Svg>;
}
export function IconArrowUp() {
  return <Svg><path d="M12 19V5M6 11l6-6 6 6" /></Svg>;
}
export function IconArrowDown() {
  return <Svg><path d="M12 5v14M6 13l6 6 6-6" /></Svg>;
}
export function IconPen() {
  return <Svg><path d="M12 19l7-7-3-3-7 7-1 4 4-1Z" /></Svg>;
}
export function IconEraser() {
  return <Svg><path d="M4 16l8-8 7 7-4 4H7l-3-3Z" /><path d="M14 19h6" /></Svg>;
}
export function IconPasskey() {
  return <Svg><circle cx="9" cy="9" r="4" /><path d="M12.5 12.5L20 20M16 16l2-2" /></Svg>;
}
export function IconUsers() {
  return <Svg><circle cx="9" cy="8" r="3.5" /><path d="M3 19c0-3 2.5-5 6-5s6 2 6 5" /><circle cx="17" cy="9" r="2.5" /><path d="M17 14c2.5 0 4 1.5 4 4" /></Svg>;
}
export function IconPayments() {
  return <Svg><rect x="3" y="6" width="18" height="12" /><path d="M3 10h18M7 14h4" /></Svg>;
}
export function IconStats() {
  return <Svg><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></Svg>;
}
export function IconRuler() {
  return <Svg><rect x="3" y="8" width="18" height="8" /><path d="M7 8v3M11 8v4M15 8v3M19 8v3" /></Svg>;
}
export function IconSettings() {
  return <Svg><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></Svg>;
}
export function IconLogout() {
  return <Svg><path d="M10 4H5v16h5" /><path d="M15 8l4 4-4 4M19 12H9" /></Svg>;
}
