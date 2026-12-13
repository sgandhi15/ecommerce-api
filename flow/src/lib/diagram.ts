/*
 * Diagram geometry, in SVG user units (a layout's viewBox W x H). Every edge
 * is a polyline, so packet positions are plain arithmetic: no DOM measuring.
 * Edge ids are documented in ./types.ts; a leading "~" reverses an edge.
 *
 * Two layouts share the same edge ids, so one playback engine drives both:
 *   wide  the whole system, left to right (desktop)
 *   tall  one endpoint's slice of it, top to bottom: only the modules and
 *         collections that endpoint touches (phones and narrow windows)
 */
import type { Flow, ModuleId } from './types';

type Pt = [number, number];

export interface Box { id: string; x: number; y: number; w: number; h: number; label: string; sub?: string }
export interface Store { id: string; label: string; x: number; y: number; body: string; rim: string }
export interface Zone { x: number; y: number; w: number; h: number; title: string; tx: number; ty: number }
export interface Bus {
  y: number;
  rail: string;
  taps: { x: number; d: string }[];
  label: { x: number; y: number };
  /** gaps in the rail where db lines cross over it */
  hops: string[];
}

export interface Layout {
  kind: 'wide' | 'tall';
  W: number;
  H: number;
  boxes: Box[];
  stores: Store[];
  containers: Zone[];
  bus: Bus | null;
  note: { x: number; y: number; text: string } | null;
  /** static wiring drawn under everything (bus edges are drawn on use) */
  wires: string[];
  /** polyline points of a forward edge id */
  points: (id: string) => Pt[];
}

export const MODULES: ModuleId[] = ['app', 'auth', 'users', 'products', 'carts', 'orders'];
const STORES = ['users', 'products', 'carts', 'orders'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const unknown = (id: string): never => {
  throw new Error(`Unknown edge: ${id}`);
};

/** A MongoDB collection as a cylinder: body outline + front rim of the lid. */
function cylinder(m: string, cx: number, top: number, rx: number, ry: number, h: number, labelY: number): Store {
  const y = top + ry;
  return {
    id: `db-${m}`,
    label: m,
    x: cx,
    y: labelY,
    body: `M${cx - rx} ${y}a${rx} ${ry} 0 0 1 ${rx * 2} 0v${h - ry * 2}a${rx} ${ry} 0 0 1 ${-rx * 2} 0z`,
    rim: `M${cx - rx} ${y}a${rx} ${ry} 0 0 0 ${rx * 2} 0`,
  };
}

/* ---- wide: the whole system ------------------------------------------ */

export const wide: Layout = (() => {
  const HTTP_Y = 85; // client -> guard -> pipe
  const RAIL_Y = 172; // router rail
  const MOD_Y = 212, MOD_W = 130, MOD_H = 64, MOD_BOTTOM = MOD_Y + MOD_H;
  const BUS_Y = 328;
  const TAP = 36; // bus tap left of a module's centre, db line right of it
  const DB_TOP = 406;
  const PIPE_X = 775;
  const MX: Record<string, number> = { app: 327, auth: 483, users: 639, products: 795, carts: 951, orders: 1107 };
  const taps = STORES.map((m) => MX[m] - TAP);

  return {
    kind: 'wide',
    W: 1240,
    H: 494,
    boxes: [
      { id: 'client', x: 30, y: 56, w: 150, h: 58, label: 'Client' },
      { id: 'guard', x: 430, y: 56, w: 160, h: 58, label: 'AuthGuard', sub: 'verifies the JWT' },
      { id: 'pipe', x: 690, y: 56, w: 170, h: 58, label: 'ValidationPipe', sub: 'checks the body' },
      ...MODULES.map((m) => ({ id: m, x: MX[m] - MOD_W / 2, y: MOD_Y, w: MOD_W, h: MOD_H, label: cap(m) })),
    ],
    stores: STORES.map((m) => cylinder(m, MX[m] + TAP, DB_TOP, 56, 9, 50, DB_TOP + 39)),
    containers: [
      { x: 220, y: 16, w: 1000, h: 344, title: 'NestJS app', tx: 240, ty: 44 },
      { x: 220, y: 382, w: 1000, h: 96, title: 'MongoDB', tx: 240, ty: 410 },
    ],
    bus: {
      y: BUS_Y,
      rail: `M${taps[0] - 28} ${BUS_Y}H${MX.orders + MOD_W / 2}`,
      taps: taps.map((x) => ({ x, d: `M${x} ${MOD_BOTTOM}V${BUS_Y}` })),
      label: { x: taps[0] - 40, y: BUS_Y + 4 },
      hops: STORES.map((m) => `M${MX[m] + TAP} ${BUS_Y - 8}V${BUS_Y + 8}`),
    },
    note: { x: 510, y: 157, text: 'public routes skip the guard' },
    wires: ['c-g', 'g-p', 'c-p', 'auth-users', ...MODULES.map((m) => `p-${m}`), ...STORES.map((m) => `db:${m}`)],
    points(id) {
      switch (id) {
        case 'c-g': return [[180, HTTP_Y], [430, HTTP_Y]];
        case 'g-p': return [[590, HTTP_Y], [690, HTTP_Y]];
        case 'c-p': return [[180, HTTP_Y], [380, HTTP_Y], [380, 138], [640, 138], [640, HTTP_Y], [690, HTTP_Y]];
        case 'auth-users': return [[MX.auth + MOD_W / 2, 244], [MX.users - MOD_W / 2, 244]];
      }
      let m: RegExpExecArray | null;
      if ((m = /^p-(\w+)$/.exec(id)) && m[1] in MX)
        return [[PIPE_X, 114], [PIPE_X, RAIL_Y], [MX[m[1]], RAIL_Y], [MX[m[1]], MOD_Y]];
      if ((m = /^db:(\w+)$/.exec(id)) && m[1] in MX) return [[MX[m[1]] + TAP, MOD_BOTTOM], [MX[m[1]] + TAP, DB_TOP]];
      if ((m = /^bus:(\w+)>(\w+)$/.exec(id)) && m[1] in MX && m[2] in MX) {
        const a = MX[m[1]] - TAP, b = MX[m[2]] - TAP;
        return [[a, MOD_BOTTOM], [a, BUS_Y], [b, BUS_Y], [b, MOD_BOTTOM]];
      }
      return unknown(id);
    },
  };
})();

/* ---- tall: one endpoint's slice, top to bottom ------------------------ */

/** Every node and edge any outcome of a flow uses. */
function usage(flow: Flow) {
  const nodes = new Set<string>(['client', 'pipe', flow.module]);
  const edges = new Set<string>();
  if (flow.guarded) nodes.add('guard');
  for (const o of flow.outcomes)
    for (const s of o.steps) {
      if (s.focus) nodes.add(s.focus);
      for (const beat of s.beats)
        for (const p of beat)
          for (const hop of p.route) {
            edges.add(hop.replace(/^~/, ''));
            for (const n of edgeEnds(hop)) nodes.add(n);
          }
    }
  return { nodes, edges };
}

const tallCache = new Map<string, Layout>();

/** The tall layout of one flow (cached: flows never change at runtime). */
export function tall(flow: Flow): Layout {
  const hit = tallCache.get(flow.id);
  if (hit) return hit;

  const { nodes, edges } = usage(flow);
  const W = 360, CX = W / 2;
  const NW = 190, NH = 46, GAP = 20; // the client -> guard -> pipe column
  const ZONE_HEAD = 26; // room for a zone's title above its first box

  const mods = MODULES.filter((m) => nodes.has(m));
  const n = mods.length, MGAP = n <= 2 ? 28 : 8;
  const MW = Math.min(NW, (W - 16 - (n - 1) * MGAP) / n);
  const x0 = (W - (n * MW + (n - 1) * MGAP)) / 2;
  const MX: Record<string, number> = Object.fromEntries(mods.map((m, i) => [m, x0 + i * (MW + MGAP) + MW / 2]));
  const TAP = Math.min(40, MW * 0.22);
  const stores = STORES.filter((m) => m in MX && nodes.has(`db-${m}`));
  const hasBus = [...edges].some((e) => e.startsWith('bus:'));

  const boxes: Box[] = [];
  let y = 8;
  boxes.push({ id: 'client', x: CX - NW / 2, y, w: NW, h: NH, label: 'Client' });
  const clientBottom = y + NH;

  const appTop = clientBottom + 14;
  y = appTop + ZONE_HEAD;
  let guardTop = 0, guardBottom = 0;
  if (flow.guarded) {
    guardTop = y;
    guardBottom = y + NH;
    boxes.push({ id: 'guard', x: CX - NW / 2, y, w: NW, h: NH, label: 'AuthGuard', sub: 'verifies the JWT' });
    y += NH + GAP;
  }
  const pipeTop = y, pipeBottom = y + NH;
  boxes.push({ id: 'pipe', x: CX - NW / 2, y, w: NW, h: NH, label: 'ValidationPipe', sub: 'checks the body' });

  const RAIL_Y = pipeBottom + 14;
  const MOD_Y = RAIL_Y + 14, MOD_H = 42, MOD_BOTTOM = MOD_Y + MOD_H;
  for (const m of mods) boxes.push({ id: m, x: MX[m] - MW / 2, y: MOD_Y, w: MW, h: MOD_H, label: cap(m) });

  const BUS_Y = MOD_BOTTOM + 24;
  const appBottom = hasBus ? BUS_Y + 16 : MOD_BOTTOM + 14;
  const containers: Zone[] = [{ x: 4, y: appTop, w: W - 8, h: appBottom - appTop, title: 'NestJS app', tx: 14, ty: appTop + 18 }];

  let H = appBottom + 8;
  let DB_TOP = 0;
  const cylinders: Store[] = [];
  if (stores.length) {
    const top = appBottom + 10;
    DB_TOP = top + ZONE_HEAD;
    const RX = Math.min(56, MW / 2 - 4), RY = 7, CH = 42;
    for (const m of stores) cylinders.push(cylinder(m, MX[m], DB_TOP, RX, RY, CH, DB_TOP + 30));
    const bottom = DB_TOP + CH + 10;
    containers.push({ x: 4, y: top, w: W - 8, h: bottom - top, title: 'MongoDB', tx: 14, ty: top + 18 });
    H = bottom + 8;
  }

  const taps = mods.map((m) => MX[m] - TAP);
  const bus: Bus | null = hasBus
    ? {
        y: BUS_Y,
        rail: `M${taps[0] - 14} ${BUS_Y}H${MX[mods[n - 1]] + MW / 2}`,
        taps: taps.map((x) => ({ x, d: `M${x} ${MOD_BOTTOM}V${BUS_Y}` })),
        label: { x: W - 14, y: BUS_Y - 9 },
        hops: stores.map((m) => `M${MX[m] + TAP} ${BUS_Y - 6}V${BUS_Y + 6}`),
      }
    : null;

  const wires = [
    ...(flow.guarded ? ['c-g', 'g-p'] : ['c-p']),
    ...(edges.has('auth-users') ? ['auth-users'] : []),
    ...mods.map((m) => `p-${m}`),
    ...stores.map((m) => `db:${m}`),
  ];

  const layout: Layout = {
    kind: 'tall',
    W,
    H,
    boxes,
    stores: cylinders,
    containers,
    bus,
    note: null,
    wires,
    points(id) {
      switch (id) {
        case 'c-g': return [[CX, clientBottom], [CX, guardTop]];
        case 'g-p': return [[CX, guardBottom], [CX, pipeTop]];
        case 'c-p': return [[CX, clientBottom], [CX, pipeTop]];
        case 'auth-users':
          if ('auth' in MX && 'users' in MX)
            return [[MX.auth + MW / 2, MOD_Y + MOD_H / 2], [MX.users - MW / 2, MOD_Y + MOD_H / 2]];
          return unknown(id);
      }
      let m: RegExpExecArray | null;
      if ((m = /^p-(\w+)$/.exec(id)) && m[1] in MX)
        return [[CX, pipeBottom], [CX, RAIL_Y], [MX[m[1]], RAIL_Y], [MX[m[1]], MOD_Y]];
      if ((m = /^db:(\w+)$/.exec(id)) && m[1] in MX && stores.includes(m[1]))
        return [[MX[m[1]] + TAP, MOD_BOTTOM], [MX[m[1]] + TAP, DB_TOP]];
      if ((m = /^bus:(\w+)>(\w+)$/.exec(id)) && m[1] in MX && m[2] in MX) {
        const a = MX[m[1]] - TAP, b = MX[m[2]] - TAP;
        return [[a, MOD_BOTTOM], [a, BUS_Y], [b, BUS_Y], [b, MOD_BOTTOM]];
      }
      return unknown(id);
    },
  };
  tallCache.set(flow.id, layout);
  return layout;
}

/* ---- shared helpers ---------------------------------------------------- */

/** Points of a route hop, honouring a leading "~". */
export const edgePoints = (L: Layout, hop: string): Pt[] =>
  hop[0] === '~' ? L.points(hop.slice(1)).reverse() : L.points(hop);

export const edgePath = (L: Layout, hop: string) => 'M' + edgePoints(L, hop).join('L');

/** The two nodes a hop connects, in travel order (the same in every layout). */
export function edgeEnds(hop: string): string[] {
  const id = hop.replace(/^~/, '');
  const fixed: Record<string, string[]> = {
    'c-g': ['client', 'guard'], 'g-p': ['guard', 'pipe'], 'c-p': ['client', 'pipe'], 'auth-users': ['auth', 'users'],
  };
  const ends =
    fixed[id] ??
    (id.startsWith('p-') ? ['pipe', id.slice(2)]
      : id.startsWith('db:') ? [id.slice(3), `db-${id.slice(3)}`]
        : [...id.slice(4).split('>'), 'bus']);
  return hop[0] === '~' ? ends.reverse() : ends;
}

/** A route flattened into one polyline with cumulative lengths. */
export function track(L: Layout, route: string[]) {
  const pts: Pt[] = route.flatMap((hop) => edgePoints(L, hop));
  const acc = [0];
  for (let i = 1; i < pts.length; i++)
    acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, acc, len: acc[acc.length - 1] };
}

export function pointAt({ pts, acc, len }: ReturnType<typeof track>, d: number): Pt {
  if (d >= len) return pts[pts.length - 1];
  let i = 1;
  while (acc[i] < d) i++;
  const seg = acc[i] - acc[i - 1], t = seg ? (d - acc[i - 1]) / seg : 0;
  return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
}
