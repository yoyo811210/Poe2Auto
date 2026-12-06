// Renders PoB colour-coded strings ("^7Life:", "^xE05030Strength") as coloured spans.
import type { ReactNode } from 'react';

// SimpleGraphic short codes. ^7 (white) is the default text colour, so it inherits.
const SHORT: Record<string, string | undefined> = {
  '0': '#000000', '1': '#ff4040', '2': '#40ff40', '3': '#6080ff', '4': '#ffff40',
  '5': '#a060ff', '6': '#40ffff', '7': undefined, '8': 'var(--muted)', '9': 'var(--faint)',
};

const CODE = /\^(x[0-9a-fA-F]{6}|[0-9])/g;

export function stripCodes(s: string): string {
  return s.replace(CODE, '');
}

export function PobText({ text }: { text: string }): ReactNode {
  const out: ReactNode[] = [];
  let color: string | undefined;
  let last = 0;
  let key = 0;
  const push = (end: number) => {
    if (end > last) out.push(<span key={key++} style={color ? { color } : undefined}>{text.slice(last, end)}</span>);
  };
  for (const m of text.matchAll(CODE)) {
    push(m.index);
    const c = m[1];
    color = c[0] === 'x' ? `#${c.slice(1)}` : SHORT[c];
    last = m.index + m[0].length;
  }
  push(text.length);
  return <>{out}</>;
}
