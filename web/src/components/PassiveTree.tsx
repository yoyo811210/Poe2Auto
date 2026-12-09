// Passive tree view (canvas): pan by dragging, zoom with the wheel, hover a node for its stats.
// Allocated nodes are gold; with an imported plan, nodes the plan has but you don't are blue
// and nodes you have that the plan doesn't are red.
import { arrow } from '../format.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ItemInfo, PassivePlan, PlanFocus, TreeEdit, TreeEditStats, TreeLayout, TreeNode, TreeState } from '../../../shared/types.ts';
import { itemArt } from '../art.ts';
import { tree as fetchTree } from '../api.ts';
import { t } from '../i18n.ts';
import { modLine, passiveName, passiveTitle } from '../names.ts';
import { hideTip, ItemHint, ItemIcon, PoeTip, showTip, tip } from './Art.tsx';
import { DefChanges } from './Survival.tsx';

// One layout per tree version / ascendancy, kept for the session.
const layouts = new Map<string, TreeLayout>();

async function loadTree(code: string): Promise<{ state: TreeState; layout: TreeLayout }> {
  // Ask without a key first only when nothing is cached; the engine sends the layout if ours is stale.
  const known = [...layouts.keys()].pop();
  let state = await fetchTree({ code, layoutKey: known });
  if (state.layout) layouts.set(state.layout.key, state.layout);
  let layout = layouts.get(state.layoutKey);
  if (!layout) {
    state = await fetchTree({ code });
    layout = state.layout!;
    layouts.set(layout.key, layout);
  }
  return { state, layout };
}

/** Half-sizes in tree units of the node icon and its frame, as PoB / the game draw them. */
function nodeSize(n: TreeNode): { icon: number; frame: number } {
  if (n.kind === 'ascStart') return { icon: 0, frame: 50 };
  if (n.asc) return n.kind === 'normal' || n.kind === 'attribute' ? { icon: 37, frame: 80 } : { icon: 54, frame: 100 };
  switch (n.kind) {
    case 'keystone': return { icon: 82, frame: 120 };
    case 'notable': return { icon: 54, frame: 80 };
    case 'socket': return { icon: 0, frame: 76 };
    case 'classStart': return { icon: 0, frame: 0 }; // the class picture marks it
    default: return { icon: 37, frame: 54 };
  }
}
const radius = (n: TreeNode) => { const s = nodeSize(n); return Math.max(s.icon, s.frame * 0.8) || 37; };

// Tree artwork extracted from PoB's game textures (npm run update:tree-art), loaded once per session.
interface ArtManifest { sprites: Record<string, { file: string; w: number; h: number }> }
let manifest: Promise<ArtManifest | null> | undefined;
let manifestValue: ArtManifest | null | undefined;
const sprites = new Map<string, HTMLImageElement | null>();
const spriteListeners = new Set<() => void>();
function sprite(name: string | undefined): HTMLImageElement | undefined {
  if (!name) return undefined;
  if (manifestValue === undefined) {
    manifest ??= fetch('./tree-art/manifest.json').then(r => (r.ok ? r.json() : null)).catch(() => null)
      .then(m => { manifestValue = m; spriteListeners.forEach(f => f()); return m; });
    return undefined;
  }
  const have = sprites.get(name);
  if (have !== undefined) return have && have.complete && have.naturalWidth > 0 ? have : undefined;
  const entry = manifestValue?.sprites[name];
  if (!entry) { sprites.set(name, null); return undefined; }
  const img = new Image();
  sprites.set(name, img);
  img.onload = () => spriteListeners.forEach(f => f());
  img.onerror = () => sprites.set(name, null);
  img.src = `./tree-art/${entry.file}`;
  return undefined;
}

interface View { scale: number; x: number; y: number }

const COLORS = {
  edge: '#3b352b', edgeOn: '#d6a84e', edgeTarget: '#4f86d6',
  node: '#1c1915', nodeStroke: '#665c4c', on: '#d6a84e', onStroke: '#ffe3a3',
  target: '#6aa8ff', extra: '#e06666', match: '#7ef0d0', start: '#8a7a5a', plan: '#6fdc6f',
};

/** A numbered passive (in the order to take it) drawn as a badge on the tree. */
export interface TreeOrderMark { id: number; label: string; asc?: boolean }

export function PassiveTreePanel({ code, targetCode, mainSkill, onApply, order, focus, compact }: {
  code: string;
  targetCode?: string;
  mainSkill?: number;
  /** Number these passives on the tree (e.g. a build's notables in the order to take them). */
  order?: TreeOrderMark[];
  /** Zoom to these nodes; `seq` changes on every request (so the same node can be shown again). */
  focus?: { ids: number[]; seq: number };
  /** Only the tree and the search (no click-to-allocate or route planner). */
  compact?: boolean;
  /** Take an edited tree (click-to-allocate preview) as the build. */
  onApply?: (code: string) => void;
}) {
  const [data, setData] = useState<{ state: TreeState; layout: TreeLayout }>();
  const [target, setTarget] = useState<TreeState>();
  const [error, setError] = useState<string>();
  const [query, setQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    setError(undefined);
    loadTree(code).then(d => { if (!cancelled) setData(d); }).catch(e => { if (!cancelled) setError((e as Error).message); });
    return () => { cancelled = true; };
  }, [code]);

  useEffect(() => {
    let cancelled = false;
    setTarget(undefined);
    if (!targetCode || targetCode === code) return;
    fetchTree({ code: targetCode, layoutKey: data?.layout.key ?? '-' })
      .then(s => { if (!cancelled) setTarget(s); })
      .catch(() => { /* overlay is optional */ });
    return () => { cancelled = true; };
  }, [targetCode, code, data?.layout.key]);

  if (error) return <div className="error">{error}</div>;
  if (!data) return <p className="muted">{t('載入天賦樹…', 'Loading the passive tree…')}</p>;
  return <TreeCanvas code={code} layout={data.layout} state={data.state} target={target} query={query} setQuery={setQuery} mainSkill={mainSkill} onApply={onApply} order={order} focus={focus} compact={compact} />;
}

/**
 * The ascendancy sits in the middle of the tree, on the centre picture (both are 1500 units in
 * radius), like the game's ascendancy panel — instead of far off to the side where PoB keeps it.
 */
function centreAscendancy(layout: TreeLayout, state: TreeState): TreeLayout {
  const ab = layout.ascBackground, ca = state.classArt;
  if (!ab || !ca) return layout;
  const dx = ca.x - ab.x, dy = ca.y - ab.y;
  const asc = new Set(layout.nodes.filter(n => n.asc).map(n => n.id));
  return {
    ...layout,
    ascBackground: undefined,
    nodes: layout.nodes.map(n => (n.asc ? { ...n, x: n.x + dx, y: n.y + dy } : n)),
    edges: layout.edges.map(e => (e.length === 5 && asc.has(e[0]) && asc.has(e[1]) ? [e[0], e[1], e[2] + dx, e[3] + dy, e[4]] as typeof e : e)),
  };
}

function TreeCanvas({ code, layout: rawLayout, state, target, query, setQuery, mainSkill, onApply, order, focus, compact }: {
  code: string;
  layout: TreeLayout;
  state: TreeState;
  target?: TreeState;
  query: string;
  setQuery: (q: string) => void;
  mainSkill?: number;
  onApply?: (code: string) => void;
  order?: TreeOrderMark[];
  focus?: { ids: number[]; seq: number };
  compact?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<View>({ scale: 0.03, x: 0, y: 0 });
  const sizeRef = useRef({ w: 800, h: 600 });
  const hoverRef = useRef<TreeNode | undefined>(undefined);
  const frame = useRef(0);

  const layout = useMemo(() => centreAscendancy(rawLayout, state), [rawLayout, state]);
  const byId = useMemo(() => new Map(layout.nodes.map(n => [n.id, n])), [layout]);

  // Click-to-allocate preview: the clicks so far (replayed by the engine) and its latest answer.
  const [editMode, setEditMode] = useState(false);
  const [toggles, setToggles] = useState<number[]>([]);
  const [edit, setEdit] = useState<TreeEdit>();
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string>();
  const editSeq = useRef(0);
  useEffect(() => { setToggles([]); setEdit(undefined); setEditError(undefined); }, [code]);
  const runEdit = useCallback(async (next: number[]) => {
    setToggles(next);
    setEditError(undefined);
    const seq = ++editSeq.current;
    if (!next.length) { setEdit(undefined); return; }
    if (!window.poe2auto) return;
    setEditBusy(true);
    const r = await window.poe2auto.treeEdit({ code, toggle: next, mainSkill });
    if (seq !== editSeq.current) return;
    setEditBusy(false);
    if (r.ok) setEdit(r.value); else setEditError(r.error);
  }, [code, mainSkill]);

  const baseAlloc = useMemo(() => new Set(state.alloc), [state]);
  const alloc = useMemo(() => new Set(edit?.alloc ?? state.alloc), [state, edit]);
  const overrides = useMemo(() => new Map((edit?.overrides ?? state.overrides).map(o => [o.id, o])), [state, edit]);
  const jewels = useMemo(() => new Map((state.jewels ?? []).map(j => [j.id, j])), [state]);
  const targetSet = useMemo(() => (target ? new Set(target.alloc) : undefined), [target]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return new Set<number>();
    return new Set(layout.nodes.filter(n => n.name.toLowerCase().includes(q) || passiveName(n.name, n.id).includes(q) || n.stats.some(s => s.toLowerCase().includes(q) || modLine(s).includes(q))).map(n => n.id));
  }, [layout, query]);

  // Node icons (game art via poe2art://), loaded on demand; a redraw follows each load.
  const icons = useRef(new Map<string, HTMLImageElement | null>());
  const redrawRef = useRef<() => void>(() => {});
  const image = (src: string): HTMLImageElement | undefined => {
    const have = icons.current.get(src);
    if (have !== undefined) return have && have.complete && have.naturalWidth > 0 ? have : undefined;
    const img = new Image();
    icons.current.set(src, img);
    img.onload = () => redrawRef.current();
    img.onerror = () => icons.current.set(src, null);
    img.src = src;
    return undefined;
  };
  const icon = (path: string) => image(`poe2art://img/${path}.webp`);

  const [plan, setPlan] = useState<PassivePlan>();
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState<string>();
  const [planPoints, setPlanPoints] = useState(10);
  const [planFocus, setPlanFocus] = useState<PlanFocus>('balanced');
  const planned = useMemo(() => new Set(plan?.added ?? []), [plan]);
  useEffect(() => { setPlan(undefined); setPlanError(undefined); }, [code]);

  const missing = targetSet ? [...targetSet].filter(id => !alloc.has(id) && byId.has(id)).length : 0;
  const extra = targetSet ? state.alloc.filter(id => !targetSet.has(id) && byId.has(id) && byId.get(id)!.kind !== 'classStart').length : 0;

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const { w, h } = sizeRef.current;
    const dpr = window.devicePixelRatio || 1;
    const v = viewRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * (w / 2 - v.x * v.scale), dpr * (h / 2 - v.y * v.scale));
    const px = 1 / v.scale; // one screen pixel in tree units

    // Visible area (tree units) for culling.
    const left = v.x - w / 2 / v.scale, right = v.x + w / 2 / v.scale;
    const top = v.y - h / 2 / v.scale, bottom = v.y + h / 2 / v.scale;
    const visible = (n: TreeNode, pad = 0) => n.x > left - pad && n.x < right + pad && n.y > top - pad && n.y < bottom + pad;

    const edgePath = (e: TreeLayout['edges'][number], a: TreeNode, b: TreeNode) => {
      ctx.beginPath();
      if (e.length === 5) {
        const [, , cx, cy, r] = e;
        const a1 = Math.atan2(a.y - cy, a.x - cx);
        let d = Math.atan2(b.y - cy, b.x - cx) - a1;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d <= -Math.PI) d += 2 * Math.PI;
        ctx.arc(cx, cy, r, a1, a1 + d, d < 0);
      } else {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    };

    // Centre artwork: class (or ascendancy) picture, the lit part of the ring turned towards the
    // class's start, then the ring itself; and the ascendancy's own picture next to its nodes.
    const ca = state.classArt;
    const drawArt = (name: string | undefined, x: number, y: number, half: number, angle?: number) => {
      const img = sprite(name);
      if (!img) return;
      if (angle === undefined) { ctx.drawImage(img, x - half, y - half, half * 2, half * 2); return; }
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
      ctx.drawImage(img, -half, -half, half * 2, half * 2);
      ctx.restore();
    };
    ctx.imageSmoothingQuality = 'high';
    if (ca) {
      drawArt(ca.image, ca.x, ca.y, ca.w);
      if (ca.active && ca.angle !== undefined) drawArt('BGTreeActive', ca.x, ca.y, ca.active, ca.angle);
      if (ca.ring) drawArt('BGTree', ca.x, ca.y, ca.ring);
    }
    const ab = layout.ascBackground;
    if (ab) drawArt(ab.image, ab.x, ab.y, ab.w);

    // Edges: dark gilded lines; allocated ones lit gold (plan / target ones in their colour).
    const hot: Array<[TreeLayout['edges'][number], TreeNode, TreeNode, string]> = [];
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(14, 1 * px);
    ctx.strokeStyle = v.scale > 0.06 ? '#2a2318' : '#2e271c';
    const plain: Array<[TreeLayout['edges'][number], TreeNode, TreeNode]> = [];
    for (const e of layout.edges) {
      const a = byId.get(e[0]), b = byId.get(e[1]);
      if (!a || !b || (!visible(a, 600) && !visible(b, 600))) continue;
      const on = alloc.has(a.id) && alloc.has(b.id);
      const tg = !on && targetSet?.has(a.id) && targetSet.has(b.id);
      const pl = !on && (planned.has(a.id) || alloc.has(a.id)) && (planned.has(b.id) || alloc.has(b.id));
      if (on) hot.push([e, a, b, COLORS.edgeOn]);
      else if (pl) hot.push([e, a, b, COLORS.plan]);
      else if (tg) hot.push([e, a, b, COLORS.edgeTarget]);
      else { edgePath(e, a, b); plain.push([e, a, b]); }
    }
    if (v.scale > 0.06) {
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#4d4130';
      for (const [e, a, b] of plain) edgePath(e, a, b);
    }
    for (const [e, a, b, color] of hot) {
      ctx.lineWidth = Math.max(22, 2.6 * px);
      ctx.strokeStyle = '#3a2a12';
      edgePath(e, a, b);
      ctx.lineWidth = Math.max(10, 1.4 * px);
      ctx.strokeStyle = color;
      edgePath(e, a, b);
    }

    // Jewel areas: the radius a socketed jewel works in (From Nothing: around its keystones;
    // ring jewels: between the inner and outer edge), so it is clear which passives it touches.
    for (const j of jewels.values()) {
      if (!j.ring) continue;
      for (const cid of j.ring.centres) {
        const c = byId.get(cid);
        if (!c || !visible(c, j.ring.outer)) continue;
        ctx.beginPath();
        ctx.arc(c.x, c.y, j.ring.outer, 0, Math.PI * 2);
        if (j.ring.inner > 0) ctx.arc(c.x, c.y, j.ring.inner, 0, Math.PI * 2, true);
        ctx.fillStyle = 'rgba(120, 170, 255, 0.07)';
        ctx.fill('evenodd');
        ctx.lineWidth = Math.max(6, 1.5 * px);
        ctx.strokeStyle = 'rgba(120, 170, 255, 0.55)';
        ctx.beginPath();
        ctx.arc(c.x, c.y, j.ring.outer, 0, Math.PI * 2);
        ctx.stroke();
        if (j.ring.inner > 0) { ctx.beginPath(); ctx.arc(c.x, c.y, j.ring.inner, 0, Math.PI * 2); ctx.stroke(); }
      }
    }

    // Nodes: game icon (half dark when not allocated) inside the game frame for its state.
    for (const n of layout.nodes) {
      if (!visible(n, 160)) continue;
      const on = alloc.has(n.id);
      const sz = nodeSize(n);
      const outer = Math.max(sz.frame, sz.icon);
      const tiny = outer * v.scale < 3.5;
      if (tiny) {
        // Zoomed far out: a dot is all that reads.
        if (n.kind === 'classStart') continue;
        const r = Math.max(outer * 0.4, (n.kind === 'keystone' ? 3 : n.kind === 'notable' || n.kind === 'socket' ? 2 : 1) * px);
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = on ? COLORS.on : planned.has(n.id) ? COLORS.plan : n.kind === 'notable' || n.kind === 'keystone' ? '#8a7a5a' : '#4f4638';
        ctx.fill();
      } else {
        if (sz.icon) {
          const img = n.icon ? icon(n.icon) : undefined;
          if (img) {
            // Not allocated: dark and colourless, like the game.
            if (!on) ctx.filter = 'grayscale(0.8) brightness(0.5)';
            ctx.drawImage(img, n.x - sz.icon, n.y - sz.icon, sz.icon * 2, sz.icon * 2);
            ctx.filter = 'none';
          } else {
            ctx.beginPath();
            ctx.arc(n.x, n.y, sz.icon * 0.92, 0, Math.PI * 2);
            ctx.fillStyle = on ? '#6b5326' : '#1c1915';
            ctx.fill();
          }
        }
        const jewel = n.kind === 'socket' ? jewels.get(n.id) : undefined;
        const jewelArt = jewel && itemArt({ base: jewel.base, title: jewel.title, rarity: jewel.rarity });
        const jewelImg = jewelArt && image(jewelArt.src);
        if (jewelImg) ctx.drawImage(jewelImg, n.x - sz.frame * 0.62, n.y - sz.frame * 0.62, sz.frame * 1.24, sz.frame * 1.24);
        const state = on ? 2 : planned.has(n.id) || (targetSet?.has(n.id) ?? false) ? 1 : 0;
        const frameName = n.ascMid ? 'AscendancyMiddle' : n.frames?.[state];
        const frame = sz.frame ? sprite(frameName) : undefined;
        if (frame) {
          if (n.ascMid && !on) ctx.globalAlpha = 0.55;
          ctx.drawImage(frame, n.x - sz.frame, n.y - sz.frame, sz.frame * 2, sz.frame * 2);
          ctx.globalAlpha = 1;
        } else if (sz.frame) {
          ctx.beginPath();
          ctx.arc(n.x, n.y, sz.icon || sz.frame * 0.7, 0, Math.PI * 2);
          ctx.lineWidth = 6;
          ctx.strokeStyle = on ? COLORS.onStroke : COLORS.nodeStroke;
          ctx.stroke();
        }
      }

      let ring: string | undefined;
      if (targetSet) {
        if (targetSet.has(n.id) && !on) ring = COLORS.target;
        else if (on && !targetSet.has(n.id) && n.kind !== 'classStart') ring = COLORS.extra;
      }
      if (planned.has(n.id) && !on) ring = COLORS.plan;
      if (edit && on && !baseAlloc.has(n.id) && n.kind !== 'classStart') ring = COLORS.plan;
      if (edit && !on && baseAlloc.has(n.id)) ring = COLORS.extra;
      if (matches.has(n.id)) ring = COLORS.match;
      if (ring) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, radius(n) + Math.max(10, 3 * px), 0, Math.PI * 2);
        ctx.lineWidth = Math.max(8, 2 * px);
        ctx.strokeStyle = ring;
        ctx.stroke();
      }
    }
    // Hovered node outline.
    const hv = hoverRef.current;
    if (hv) {
      ctx.beginPath();
      ctx.arc(hv.x, hv.y, Math.max(radius(hv), 1.6 * px) + Math.max(8, 2 * px), 0, Math.PI * 2);
      ctx.lineWidth = Math.max(5, 1.5 * px);
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }

    // Names of notables / keystones when zoomed in enough to read them.
    if (v.scale > 0.16) {
      ctx.font = `${12 * px}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#cbbd9e';
      for (const n of layout.nodes) {
        if ((n.kind === 'notable' || n.kind === 'keystone') && visible(n)) ctx.fillText(passiveName(n.name, n.id), n.x, n.y + radius(n) + 14 * px);
      }
    }

    // Order badges: the number to take each passive in, a constant size on screen.
    if (order?.length) {
      const br = 10 * px;
      ctx.font = `bold ${12 * px}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const m of order) {
        const n = byId.get(m.id);
        if (!n || !visible(n, 40 * px)) continue;
        const off = Math.max(radius(n), 4 * px) * 0.75;
        const bx = n.x + off, by = n.y - off;
        const wide = m.label.length > 2 ? br * 1.4 : br;
        ctx.beginPath();
        ctx.ellipse(bx, by, wide, br, 0, 0, Math.PI * 2);
        ctx.fillStyle = m.asc ? '#b98cff' : '#f0c060';
        ctx.fill();
        ctx.lineWidth = 2 * px;
        ctx.strokeStyle = '#1a1510';
        ctx.stroke();
        ctx.fillStyle = '#1a1510';
        ctx.fillText(m.label, bx, by + 0.5 * px);
      }
      ctx.textBaseline = 'alphabetic';
    }
  }, [layout, byId, alloc, baseAlloc, edit, jewels, targetSet, matches, planned, state.classArt, order]);

  const redraw = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(draw);
  }, [draw]);
  redrawRef.current = redraw;
  useEffect(() => {
    const f = () => redrawRef.current();
    spriteListeners.add(f);
    return () => { spriteListeners.delete(f); };
  }, []);

  /** Fit a set of nodes (or the whole tree) into the view. */
  const fit = useCallback((ids?: number[]) => {
    const pts = (ids && ids.length ? ids.map(id => byId.get(id)).filter((n): n is TreeNode => !!n) : layout.nodes.filter(n => !n.asc));
    if (!pts.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of pts) { minX = Math.min(minX, n.x); minY = Math.min(minY, n.y); maxX = Math.max(maxX, n.x); maxY = Math.max(maxY, n.y); }
    const span = Math.max(maxX - minX, maxY - minY, 2500);
    const { w, h } = sizeRef.current;
    viewRef.current = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, scale: Math.min(w, h) / (span * 1.15) };
    redraw();
  }, [byId, layout, redraw]);

  const runPlan = async () => {
    if (!window.poe2auto) return;
    setPlanBusy(true); setPlanError(undefined);
    const r = await window.poe2auto.planPassives({ code, points: planPoints, focus: planFocus });
    setPlanBusy(false);
    if (!r.ok) { setPlanError(r.error); return; }
    setPlan(r.value);
    if (r.value.added.length) fit(r.value.added);
  };

  // Canvas size follows its container.
  useEffect(() => {
    const wrap = wrapRef.current, canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth, h = wrap.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { w, h };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      redraw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [redraw]);

  // Start on the allocated part of the tree (plus the plan's, if any).
  const fitKey = `${layout.key}|${state.alloc.length}|${target?.alloc.length ?? 0}`;
  useEffect(() => {
    const ids = [...state.alloc, ...(target?.alloc ?? [])].filter(id => byId.get(id)?.kind !== 'classStart' && !byId.get(id)?.asc);
    requestAnimationFrame(() => fit(ids.length ? ids : undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // Zoom to what the parent asks for (a passive picked in a list next to the tree).
  useEffect(() => {
    if (!focus?.ids.length) return;
    const ids = focus.ids;
    requestAnimationFrame(() => {
      fit(ids);
      if (ids.length === 1) { viewRef.current.scale = 0.2; redraw(); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.seq]);

  useEffect(() => { redraw(); }, [redraw]);

  // ---- interaction --------------------------------------------------------------------
  const toTree = (clientX: number, clientY: number) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    const { w, h } = sizeRef.current;
    return { x: v.x + (clientX - rect.left - w / 2) / v.scale, y: v.y + (clientY - rect.top - h / 2) / v.scale };
  };

  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | undefined>(undefined);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    (e.target as Element).releasePointerCapture(e.pointerId);
    const clicked = drag.current && !drag.current.moved;
    drag.current = undefined;
    // Preview mode: a click on a node allocates it (with its path) or takes it off.
    const n = hoverRef.current;
    if (clicked && editMode && n && n.kind !== 'classStart' && n.kind !== 'ascStart') void runEdit([...toggles, n.id]);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) {
      const v = viewRef.current;
      if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true;
      v.x = d.vx - (e.clientX - d.x) / v.scale;
      v.y = d.vy - (e.clientY - d.y) / v.scale;
      hideTip();
      redraw();
      return;
    }
    const p = toTree(e.clientX, e.clientY);
    const v = viewRef.current;
    let best: TreeNode | undefined, bestD = Infinity;
    for (const n of layout.nodes) {
      const reach = Math.max(radius(n), 7 / v.scale);
      const dx = n.x - p.x, dy = n.y - p.y;
      const dd = dx * dx + dy * dy;
      if (dd < reach * reach && dd < bestD) { best = n; bestD = dd; }
    }
    if (best !== hoverRef.current) { hoverRef.current = best; redraw(); }
    if (best) {
      const o = overrides.get(best.id);
      const status = alloc.has(best.id)
        ? t('已點', 'Allocated')
        : targetSet?.has(best.id) ? t('規劃有、你還沒點', 'In the plan, not allocated') : t('未點', 'Not allocated');
      const jewel = jewels.get(best.id);
      showTip(
        <PoeTip kind={`node-${best.kind}`} head={o?.name ? passiveName(o.name) : passiveTitle(best)}
          sub={<>{KIND_LABEL[best.kind] ? t(...KIND_LABEL[best.kind]) : best.kind} · {status}{o?.weaponSet ? ` · ${t('武器組 {n}', 'Weapon set {n}', { n: o.weaponSet })}` : ''}</>}>
          {best.icon && <img className="poe-tip-icon" src={`poe2art://img/${best.icon}.webp`} alt="" />}
          {(o?.stats ?? best.stats).length > 0 && <ul className="poe-tip-mods">{(o?.stats ?? best.stats).map((s, i) => <li key={i}>{modLine(s)}</li>)}</ul>}
          {jewel && <JewelTip jewel={jewel} />}
          {editMode && best.kind !== 'classStart' && best.kind !== 'ascStart' && (
            <div className="poe-tip-meta">{alloc.has(best.id) ? t('點一下：取消這點（連同之後接的點）', 'Click: remove it (and what hangs on it)') : t('點一下：加點（含路徑）', 'Click: allocate it (with its path)')}</div>
          )}
        </PoeTip>,
        e.clientX, e.clientY,
      );
    } else {
      hideTip();
    }
  };
  const onWheel = useCallback((e: WheelEvent) => {
    e.preventDefault();
    const v = viewRef.current;
    const rect = canvasRef.current!.getBoundingClientRect();
    const { w, h } = sizeRef.current;
    const mx = e.clientX - rect.left - w / 2, my = e.clientY - rect.top - h / 2;
    const before = { x: v.x + mx / v.scale, y: v.y + my / v.scale };
    v.scale = Math.min(1.5, Math.max(0.01, v.scale * Math.exp(-e.deltaY * 0.0015)));
    v.x = before.x - mx / v.scale;
    v.y = before.y - my / v.scale;
    hideTip();
    redraw();
  }, [redraw]);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [onWheel]);

  const allocatedCount = state.alloc.filter(id => { const n = byId.get(id); return n && n.kind !== 'classStart' && n.kind !== 'ascStart'; }).length;

  return (
    <div className="tree-view">
      <div className="tree-toolbar">
        <span className="muted small">
          {t('已點 {n} 點', '{n} allocated', { n: allocatedCount })}
          {targetSet && t('，規劃還差 {m} 點、多點 {x} 點', '; plan: {m} missing, {x} extra', { m: missing, x: extra })}
        </span>
        <input className="tree-search" type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder={t('搜尋天賦（名稱或效果）', 'Search passives (name or effect)')} />
        {matches.size > 0 && <span className="muted small">{t('{n} 個符合', '{n} found', { n: matches.size })}</span>}
        <button className="ghost small" onClick={() => fit(state.alloc.filter(id => byId.get(id)?.kind !== 'classStart'))}>{t('回到已點', 'My passives')}</button>
        {matches.size > 0 && <button className="ghost small" onClick={() => fit([...matches])}>{t('看搜尋結果', 'Show matches')}</button>}
        <button className="ghost small" onClick={() => fit()}>{t('整棵樹', 'Whole tree')}</button>
        {!compact && <button className={`small edit-toggle ${editMode ? 'primary' : 'ghost'}`} disabled={!window.poe2auto} onClick={() => setEditMode(m => !m)}
          title={t('開啟後點天賦就能試加點／取消，馬上看到傷害、生命、抗性等數字的變化', 'Click nodes to try allocating / removing them and see the effect')}>
          {editMode ? t('模擬加點中', 'Preview on') : t('模擬加點', 'Try allocating')}
        </button>}
      </div>
      {(editMode || edit) && (
        <EditSummary edit={edit} busy={editBusy} error={editError} clicks={toggles.length}
          onUndo={() => void runEdit(toggles.slice(0, -1))} onClear={() => void runEdit([])}
          onApply={edit && onApply ? () => { onApply(edit.code); setEditMode(false); } : undefined} />
      )}
      {!compact && <div className="tree-toolbar plan-bar">
        <span className="small">{t('路線規劃：再點', 'Plan the next')}</span>
        <input type="number" className="plan-points" min={1} max={40} value={planPoints} disabled={planBusy}
          onChange={e => setPlanPoints(Math.min(40, Math.max(1, Math.round(Number(e.target.value) || 1))))} />
        <span className="small">{t('點，優先', 'points, favouring')}</span>
        <select value={planFocus} disabled={planBusy} onChange={e => setPlanFocus(e.target.value as PlanFocus)}>
          <option value="balanced">{t('攻守平衡', 'Balanced')}</option>
          <option value="dps">{t('傷害', 'Damage')}</option>
          <option value="defence">{t('防禦（生命池、抗性、減傷）', 'Defence (pool, resists, mitigation)')}</option>
        </select>
        <button className="small" disabled={planBusy || !window.poe2auto} onClick={() => void runPlan()}>
          {planBusy ? t('PoB 計算中…', 'PoB is working…') : t('規劃路線', 'Plan route')}
        </button>
        {plan && <button className="ghost small" onClick={() => setPlan(undefined)}>{t('清除規劃', 'Clear plan')}</button>}
        {plan && plan.added.length > 0 && <button className="ghost small" onClick={() => fit(plan.added)}>{t('看規劃', 'Show plan')}</button>}
        {planError && <span className="error small">{planError}</span>}
      </div>}
      <div className="tree-canvas" ref={wrapRef}>
        <canvas ref={canvasRef} className={editMode ? 'editing' : undefined} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerMove={onPointerMove}
          onPointerLeave={() => { hoverRef.current = undefined; hideTip(); redraw(); }} />
      </div>
      <div className="tree-legend small">
        <span><i className="dot on" />{t('已點', 'Allocated')}</span>
        {targetSet && <span><i className="dot target" />{t('規劃有、還沒點', 'In plan, not allocated')}</span>}
        {targetSet && <span><i className="dot extra" />{t('規劃沒有的', 'Not in plan')}</span>}
        {plan && <span><i className="dot planned" />{t('建議路線', 'Suggested route')}</span>}
        {!!order?.length && <span><i className="dot order" />{t('數字：建議的點法順序', 'Numbers: the order to take them')}</span>}
        <span className="faint">{t('拖曳移動、滾輪縮放、滑鼠指著看效果', 'Drag to pan, scroll to zoom, hover for details')}</span>
      </div>
      {plan && <PlanSteps plan={plan} byId={byId} onFocus={ids => fit(ids)} />}
      {(state.jewels?.length ?? 0) > 0 && (
        <div className="tree-jewels">
          <h4>{t('天賦樹上的珠寶', 'Jewels in the tree')}</h4>
          <div className="tree-jewel-list">
            {state.jewels!.map(j => (
              <button key={j.id} className="tree-jewel" onClick={() => fit([j.id])}>
                <ItemIcon art={itemArt({ base: j.base, title: j.title, rarity: j.rarity })} label={j.name} scale={0.7}
                  hint={<ItemHint name={j.name} rarity={j.rarity} base={j.base} lines={j.mods} sub={j.radius ? t('範圍：{r}', 'Radius: {r}', { r: j.radius }) : undefined} />} />
                <span>{j.title || j.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const pct = (n: number) => `${arrow(n)}${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;

/** The socketed jewel, inside the socket's tooltip. */
function JewelTip({ jewel }: { jewel: ItemInfo & { radius?: string } }) {
  return (
    <div className="poe-tip-jewel">
      <div className="poe-tip-meta">{t('已插入：{n}', 'Socketed: {n}', { n: jewel.title || jewel.name })}{jewel.radius ? ` · ${t('範圍：{r}', 'Radius: {r}', { r: jewel.radius })}` : ''}</div>
      {(jewel.mods?.length ?? 0) > 0 && <ul className="poe-tip-mods">{jewel.mods!.map((m, i) => <li key={i}>{modLine(m)}</li>)}</ul>}
    </div>
  );
}

const EDIT_ROWS: Array<[keyof TreeEditStats, string, string, 'pct' | 'num' | 'res']> = [
  ['CombinedDPS', 'DPS', 'DPS', 'pct'], ['TotalEHP', '有效生命', 'EHP', 'pct'], ['Life', '生命', 'Life', 'num'],
  ['EnergyShield', '能量護盾', 'Energy shield', 'num'], ['Mana', '魔力', 'Mana', 'num'], ['Spirit', '精魂', 'Spirit', 'num'],
  ['Armour', '護甲', 'Armour', 'num'], ['Evasion', '閃避', 'Evasion', 'num'],
  ['FireResist', '火焰抗性', 'Fire res', 'res'], ['ColdResist', '冰冷抗性', 'Cold res', 'res'],
  ['LightningResist', '閃電抗性', 'Lightning res', 'res'], ['ChaosResist', '混沌抗性', 'Chaos res', 'res'],
  ['Str', '力量', 'Str', 'num'], ['Dex', '敏捷', 'Dex', 'num'], ['Int', '智慧', 'Int', 'num'],
];

/** What the clicked changes do: points and the stats that moved. */
function EditSummary({ edit, busy, error, clicks, onUndo, onClear, onApply }: {
  edit?: TreeEdit; busy: boolean; error?: string; clicks: number;
  onUndo: () => void; onClear: () => void; onApply?: () => void;
}) {
  const fmt = (n: number) => Math.round(n).toLocaleString();
  const rows = edit ? EDIT_ROWS.filter(([k]) => Math.abs(edit.after[k] - edit.before[k]) > 0.05) : [];
  return (
    <div className="tree-toolbar edit-bar">
      {!edit && !busy && !error && <span className="small muted">{t('在樹上點天賦試加點；再點一次取消。', 'Click nodes on the tree to try them; click again to remove.')}</span>}
      {busy && <span className="small muted">{t('PoB 計算中…', 'PoB is working…')}</span>}
      {error && <span className="error small">{error}</span>}
      {edit && (
        <span className="edit-stats small">
          <b>{t('天賦點 {a} → {b}', 'Points {a} → {b}', { a: edit.before.points, b: edit.after.points })}</b>
          {edit.after.ascPoints !== edit.before.ascPoints && <b>{t('昇華 {a} → {b}', 'Ascendancy {a} → {b}', { a: edit.before.ascPoints, b: edit.after.ascPoints })}</b>}
          {rows.length === 0 && <span className="faint">{t('數值沒有變化', 'No stat changes')}</span>}
          {rows.map(([k, zh, en, kind]) => {
            const a = edit.before[k], b = edit.after[k], d = b - a;
            const text = kind === 'pct' && a > 0 ? pct((d / a) * 100) : `${d > 0 ? '+' : ''}${fmt(d)}${kind === 'res' ? '%' : ''}`;
            return <span key={k} className={d > 0 ? 'pos' : 'neg'}>{t(zh, en)} {text}</span>;
          })}
          {edit.skipped.length > 0 && <span className="faint">{t('{n} 個點不到（沒有路徑）', '{n} unreachable', { n: edit.skipped.length })}</span>}
        </span>
      )}
      <span className="edit-actions">
        <button className="ghost small" disabled={!clicks || busy} onClick={onUndo}>{t('上一步', 'Undo')}</button>
        <button className="ghost small" disabled={!clicks || busy} onClick={onClear}>{t('全部還原', 'Reset')}</button>
        {onApply && <button className="small primary" disabled={busy} onClick={onApply}>{t('套用成我的配裝', 'Use as my build')}</button>}
      </span>
    </div>
  );
}

/** The planner's picks in the order it took them. */
function PlanSteps({ plan, byId, onFocus }: { plan: PassivePlan; byId: Map<number, TreeNode>; onFocus: (ids: number[]) => void }) {
  if (!plan.steps.length) return <p className="muted small plan-steps">{t('找不到能提升的天賦（可能點數不夠走到下一個重要天賦）。', 'No passive improves the build (maybe not enough points to reach the next notable).')}</p>;
  return (
    <div className="plan-steps">
      <p className="small">
        {t('用 {u} 點：DPS {d}、EHP {e}', '{u} points: DPS {d}, EHP {e}', { u: plan.used, d: pct(plan.dpsPct), e: pct(plan.ehpPct) })}
        {' '}<DefChanges def={plan.def} max={6} />
        <span className="faint">{t('（每一步挑「每點提升最多」的天賦，約 {s} 秒）', ' (each step takes the best gain per point; {s}s)', { s: plan.seconds.toFixed(1) })}</span>
      </p>
      <table className="up-table">
        <thead><tr><th>#</th><th>{t('天賦', 'Passive')}</th><th className="num">{t('點數', 'Points')}</th><th className="num">DPS</th><th className="num">EHP</th></tr></thead>
        <tbody>
          {plan.steps.map((s, i) => {
            const node = byId.get(s.id);
            const title = passiveTitle({ name: s.name, id: s.id, kind: s.kind, stats: s.stats });
            return (
              <tr key={s.id} className="pickable" onClick={() => onFocus(s.path?.length ? s.path : [s.id])}
                {...tip(<PoeTip kind={`node-${s.kind}`} head={title}><ul className="poe-tip-mods">{(s.stats ?? node?.stats ?? []).map((l, k) => <li key={k}>{modLine(l)}</li>)}</ul></PoeTip>)}>
                <td className="faint">{i + 1}</td>
                <td>{title}{s.kind === 'notable' || s.kind === 'keystone' ? <span className="faint small"> · {t(KIND_LABEL[s.kind][0], KIND_LABEL[s.kind][1])}</span> : null}</td>
                <td className="num">{s.cost}</td>
                <td className={`num ${s.dpsPct > 0.05 ? 'pos' : 'faint'}`}>{pct(s.dpsPct)}</td>
                <td className={`num ${s.ehpPct > 0.05 ? 'pos' : 'faint'}`}>{pct(s.ehpPct)}<DefChanges def={s.def} max={2} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="faint small">{t('每步的 % 是以當下（已點前面步驟）為基準。點一列可在樹上定位。', 'Each step\x27s % is relative to the build after the earlier steps. Click a row to locate it.')}</p>
    </div>
  );
}

const KIND_LABEL: Record<string, [string, string]> = {
  normal: ['小天賦', 'Passive'], notable: ['重要天賦', 'Notable'], keystone: ['核心天賦', 'Keystone'],
  socket: ['珠寶插槽', 'Jewel socket'], attribute: ['屬性天賦', 'Attribute'], classStart: ['職業起點', 'Class start'],
  ascStart: ['昇華起點', 'Ascendancy start'],
};
