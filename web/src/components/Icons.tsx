// 自繪的線條圖示(內嵌 SVG:不用下載,離線也有)。同一套 24x24、1.8 線寬,每個頁面一個、不重複。
const PATHS = {
  overview: 'M4 4h7v7H4z M13 4h7v4h-7z M13 10h7v10h-7z M4 13h7v7H4z',
  goal: 'M6 21V4 M6 4h12l-3 4 3 4H6',
  skills: 'M12 3l7 6-7 12L5 9z M5 9h14',
  items: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z',
  tree: 'M12 4a2 2 0 100 4 2 2 0 000-4z M6 16a2 2 0 100 4 2 2 0 000-4z M18 16a2 2 0 100 4 2 2 0 000-4z M12 8v4 M12 12l-5 4 M12 12l5 4',
  settings: 'M4 7h10 M18 7h2 M16 5v4 M4 17h4 M12 17h8 M10 15v4',
  checkup: 'M3 12h4l2-6 4 12 2-6h6',
  market: 'M12 4v16 M6 20h12 M5 7h14 M5 7l-3 6h6z M19 7l-3 6h6z',
  craft: 'M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z M9 9h6 M9 13h6',
  check: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13z M15 15l6 6',
  workshop: 'M14 4l6 6-3 3-6-6z M13 9l-9 9 2 2 9-9',
  leveling: 'M4 20h4v-4h4v-4h4V8h4 M14 4h6v4',
  compare: 'M4 8h15l-4-4 M20 16H5l4 4',
  targets: 'M12 3a9 9 0 100 18 9 9 0 000-18z M12 8a4 4 0 100 8 4 4 0 000-8z',
  missing: 'M4 6l2 2 3-4 M12 6h8 M4 12h4v4H4z M12 14h8 M12 20h8',
  kb: 'M3 5c4-2 7-1 9 1 2-2 5-3 9-1v14c-4-2-7-1-9 1-2-2-5-3-9-1z M12 6v14',
  regex: 'M9 5l-6 7 6 7 M15 5l6 7-6 7',
  solver: 'M5 3h14v18H5z M8 7h8 M8 12h2 M14 12h2 M8 17h2 M14 17h2',
  prices: 'M4 20V4 M4 20h16 M7 15l4-5 3 3 5-7',
  filter: 'M3 5h18l-7 8v7l-4-2v-5z',
  // 元素
  fire: 'M12 3c1 4 6 6 6 11a6 6 0 01-12 0c0-3 2-4 3-6 1 2 2 2 2 2 1-2 1-4 1-7z',
  cold: 'M12 3v18 M4 7.5l16 9 M20 7.5l-16 9 M9 4l3 3 3-3 M9 20l3-3 3 3',
  lightning: 'M13 3L5 13h6l-1 8 9-11h-6z',
  chaos: 'M12 3a9 9 0 100 18 9 9 0 000-18z M12 7a5 5 0 105 5 3 3 0 10-3 3',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, color, title }: { name: IconName; size?: number; color?: string; title?: string }) {
  return (
    <svg className={`ui-icon ui-icon-${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? 'currentColor'}
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      <path d={PATHS[name]} />
    </svg>
  );
}
