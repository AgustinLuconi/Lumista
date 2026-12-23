// Íconos de línea (24×24, stroke = currentColor).
const PATHS = {
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M8 11h6"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  templates:
    '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  text: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  shapes: '<circle cx="8" cy="8" r="4.5"/><rect x="11.5" y="11.5" width="9" height="9" rx="1.5"/>',
  image:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5L5 20"/>',
  filters: '<circle cx="9" cy="9" r="5.5"/><circle cx="15" cy="9" r="5.5"/><circle cx="12" cy="15" r="5.5"/>',
  adjust:
    '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  cutout:
    '<path d="M12 3c-3 0-5 2.2-5 5 0 1.6.6 2.7 1.4 3.6L6 21h12l-2.4-9.4c.8-.9 1.4-2 1.4-3.6 0-2.8-2-5-5-5Z"/><path d="M3 3l3 3M21 3l-3 3" stroke-dasharray="2 2"/>',
  eraser:
    '<path d="m7 21-4-4a2 2 0 0 1 0-2.8L13.2 4a2 2 0 0 1 2.8 0l5 5a2 2 0 0 1 0 2.8L12 21Z"/><path d="M7 21h14M8.5 9.5l6 6"/>',
  sticker:
    '<path d="M15.5 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h7l8-8V6a3 3 0 0 0-3-3h-2.5Z"/><path d="M13 21v-5a3 3 0 0 1 3-3h5"/><path d="M8.5 10h.01M14.5 10h.01M9 14.5c1.5 1.3 4.5 1.3 6 0"/>',
  collage: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18M3 12h9"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  flipH: '<path d="M12 3v18M8 7 3 12l5 5V7ZM16 7l5 5-5 5V7Z"/>',
  flipV: '<path d="M3 12h18M7 8l5-5 5 5H7ZM7 16l5 5 5-5H7Z"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  sparkle:
    '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M2 6h14a2 2 0 0 1 2 2v14"/>',
  brush:
    '<path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L12 14.8 9.2 12l9.2-9.4Z"/><path d="M9 14.5c-2 0-3.5 1.5-3.5 3.5 0 1.2-.8 2-2 2 1 1 2.3 1.5 3.5 1.5 2.5 0 4.5-2 4.5-4.5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  paste: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11h6M9 15h4"/>',
  duplicate:
    '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11M14 11v6M11 14h6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  share:
    '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.3 10.8 7.4-4.3M8.3 13.2l7.4 4.3"/>',
  forward: '<path d="M12 13V3M8 7l4-4 4 4"/><path d="m4 14 8 4 8-4"/><path d="m4 18 8 4 8-4" opacity=".5"/>',
  backward:
    '<path d="m4 6 8 4 8-4" opacity=".5"/><path d="m4 10 8 4 8-4"/><path d="M12 22V13M8 18l4 4 4-4"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  selRect: '<rect x="4" y="4" width="16" height="16" rx="1" stroke-dasharray="3.2 2.6"/>',
  selEllipse: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3.2 2.6"/>',
  lasso:
    '<path d="M7 16.5C4.6 15.4 3 13.4 3 11c0-4 4-7 9-7s9 3 9 7-4 7-9 7c-.8 0-1.6-.1-2.3-.2"/><path d="M7 14.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM7 18.5c0 1.5-.8 2.5-2 3"/>',
  wand: '<path d="m4 20 10-10M12.5 8.5l3 3"/><path d="M17 3v4M15 5h4M20 11v3M18.5 12.5h3M9 4v2M8 5h2"/>',
  subject:
    '<circle cx="12" cy="8.5" r="3.5"/><path d="M5.5 20c.6-3.8 3.2-6 6.5-6s5.9 2.2 6.5 6"/><path d="M3 7V4a1 1 0 0 1 1-1h3M17 3h3a1 1 0 0 1 1 1v3"/>',
  selAll:
    '<rect x="4" y="4" width="16" height="16" rx="1" stroke-dasharray="3.2 2.6"/><rect x="8.5" y="8.5" width="7" height="7" fill="currentColor" stroke="none"/>',
  invert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor"/>',
  feather: '<circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="1.5 3"/>',
  deselect:
    '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" stroke-dasharray="3 2"/><path d="m9 9 6 6M15 9l-6 6"/>',
  modeNew: '<rect x="5" y="5" width="14" height="14" rx="1.5" fill="currentColor" fill-opacity=".35"/>',
  modeAdd: '<path d="M4 4h11v5h5v11H9v-5H4Z" fill="currentColor" fill-opacity=".35"/>',
  modeSub:
    '<path d="M4 4h11v5H9v6H4Z" fill="currentColor" fill-opacity=".35"/><path d="M9 15v5h11V9h-5" stroke-dasharray="2 2"/>',
  modeInt:
    '<path d="M9 9h6v6H9Z" fill="currentColor" fill-opacity=".6"/><path d="M4 4h11v11H4ZM9 9h11v11H9Z" stroke-dasharray="2 2"/>',
  target: '<circle cx="12" cy="12" r="6"/><path d="M12 2v7M12 15v7M2 12h7M15 12h7"/>',
  stamp:
    '<path d="M9.5 13.5c0-2-1.5-3-1.5-5.5a4 4 0 0 1 8 0c0 2.5-1.5 3.5-1.5 5.5"/><path d="M5 18v-2.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2V18ZM5 21h14"/>',
  heal: '<rect x="1.5" y="8" width="21" height="8" rx="4" transform="rotate(-45 12 12)"/><path d="M10.5 12h.01M13.5 12h.01M12 10.5h.01M12 13.5h.01"/>',
  magic:
    '<path d="m7 21-4-4a2 2 0 0 1 0-2.8L12 5.2a2 2 0 0 1 2.8 0l4 4a2 2 0 0 1 0 2.8L10 21Z"/><path d="M7.5 9.7 14.3 16.5M7 21h9"/><path d="M20 14v3M18.5 15.5h3M19 3v2M18 4h2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  fill: '<path d="m4 12 8-8 8 8-7.3 7.3a1 1 0 0 1-1.4 0Z"/><path d="M4 12h16M9.5 6.5 7 4"/><path d="M21 16.5c.8 1.2 1.2 2 1.2 2.6a1.3 1.3 0 0 1-2.5 0c0-.6.4-1.4 1.3-2.6Z"/>',
  hand: '<path d="M8 12.5V5.7a1.6 1.6 0 0 1 3.2 0V11M11.2 10.5V4.1a1.6 1.6 0 0 1 3.2 0v6.4M14.4 10.7V5.7a1.6 1.6 0 0 1 3.2 0V14c0 4-2.3 7-6.2 7-3 0-4.3-1.4-5.7-3.8L3.5 13.5c-.6-1 .6-2.3 1.8-1.6L8 14"/>',
  picker:
    '<path d="m13 7 4 4M15 9l-8.5 8.5L4 20l2.5-2.5M11.5 5.5l7 7M14.5 8.5l3.2-3.2a2 2 0 0 1 2.8 2.8l-3.2 3.2"/><path d="M6.5 17.5 5 16l7.5-7.5"/>',
  swap: '<path d="M7 4 3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7"/>',
  center: '<circle cx="12" cy="12" r="3"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
  fit: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>',
  rotateLeft: '<path d="M4 11a8 8 0 1 1 2.3 5.7"/><path d="M4 4v7h7"/>',
  mask: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
  group: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  clip: '<path d="M7 5v7a3 3 0 0 0 3 3h7"/><path d="m13.5 11.5 3.5 3.5-3.5 3.5"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="2.6"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.7-6.2L3.5 8.5"/><path d="M3.5 4v4.5H8M12 7.5V12l3 2"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  file: '<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v5h5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  curves: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M4 20C10 19 9 6 20 4"/>',
  levels: '<path d="M3 19h18M5 19v-4M8 19v-8M11 19V6M14 19V9M17 19v-6M20 19v-2"/>',
  drop: '<path d="M12 3s6.5 6.8 6.5 11.3a6.5 6.5 0 0 1-13 0C5.5 9.8 12 3 12 3Z"/>',
  bw: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M20 4 4 20h15a1 1 0 0 0 1-1Z" fill="currentColor"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  cut: '<circle cx="6" cy="6.5" r="2.5"/><circle cx="6" cy="17.5" r="2.5"/><path d="M8 8l12 9M8 16l12-9"/>',
  layerNew: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 7 3.9M18 14v7M14.5 17.5h7"/>',
  home: '<path d="m4 11 8-7 8 7v8a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1Z"/>',
  compare:
    '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M12 2.5v19"/><path d="M12 5h6.5a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H12Z" fill="currentColor" fill-opacity=".4"/>',
  sharpen: '<path d="M12 4 21 19.5H3Z"/><path d="M12 4v15.5H3Z" fill="currentColor" fill-opacity=".4"/>',
  denoise:
    '<path d="M5 5h.01M9.5 6.5h.01M5.5 10h.01M4.5 15h.01M8.5 13.5h.01M6 19h.01M10 18h.01M10.5 10h.01" stroke-width="2.4"/><path d="M14 4v16M14 6h6M14 12h6M14 18h6"/>',
  grain:
    '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M8 8h.01M12 7.5h.01M16 9h.01M9.5 11.5h.01M14 12.5h.01M7.5 15h.01M12 16h.01M16.5 16h.01" stroke-width="2.2"/>',
  pixelate:
    '<rect x="3.5" y="3.5" width="17" height="17" rx="1"/><path d="M3.5 9.2h5.7V3.5M14.8 3.5v5.7h5.7M9.2 9.2h5.6v5.6H9.2ZM3.5 14.8h5.7v5.7M20.5 14.8h-5.7v5.7" fill="currentColor" fill-opacity=".3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.7c0 1.7-2.4 2.1-2.4 3.8M12 17h.01"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'size-5' }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`flex-none ${className}`}
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  );
}
