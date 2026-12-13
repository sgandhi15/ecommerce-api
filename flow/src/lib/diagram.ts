/*
 * Diagram geometry, in SVG user units (viewBox W x H). Every edge is a
 * polyline, so packet positions are plain arithmetic: no DOM measuring.
 * Edge ids are documented in ./types.ts; a leading "~" reverses an edge.
 */
import type { ModuleId } from './types';

export const W = 1240;
export const H = 494;

type Pt = [number, number];

const HTTP_Y = 85; // client -> guard -> pipe
const RAIL_Y = 172; // router rail
const MOD_Y = 212;
const MOD_W = 130;
const MOD_H = 64;
const MOD_BOTTOM = MOD_Y + MOD_H;
const BUS_Y = 328;
const TAP = 36; // bus tap left of a module's centre, db line right of it
const DB_TOP = 406;
const PIPE_X = 775;

export const MODULES: ModuleId[] = ['app', 'auth', 'users', 'products', 'carts', 'orders'];
const MX: Record<string, number> = { app: 327, auth: 483, users: 639, products: 795, carts: 951, orders: 1107 };
const STORES = ['users', 'products', 'carts', 'orders'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export interface Box { id: string; x: number; y: number; w: number; h: number; label: string; sub?: string }

export const boxes: Box[] = [
  { id: 'client', x: 30, y: 56, w: 150, h: 58, label: 'Client' },
  { id: 'guard', x: 430, y: 56, w: 160, h: 58, label: 'AuthGuard', sub: 'verifies the JWT' },
  { id: 'pipe', x: 690, y: 56, w: 170, h: 58, label: 'ValidationPipe', sub: 'checks the body' },
  ...MODULES.map((m) => ({ id: m, x: MX[m] - MOD_W / 2, y: MOD_Y, w: MOD_W, h: MOD_H, label: cap(m) })),
];

/** MongoDB collections as cylinders: body outline + front rim of the lid. */
export const stores = STORES.map((m) => {
  const cx = MX[m] + TAP, rx = 56, ry = 9, h = 50, y = DB_TOP + ry;
  return {
    id: `db-${m}`,
    label: m,
    x: cx,
    y: DB_TOP + 39,
    body: `M${cx - rx} ${y}a${rx} ${ry} 0 0 1 ${rx * 2} 0v${h - ry * 2}a${rx} ${ry} 0 0 1 ${-rx * 2} 0z`,
    rim: `M${cx - rx} ${y}a${rx} ${ry} 0 0 0 ${rx * 2} 0`,
  };
});

export const containers = [
  { x: 220, y: 16, w: 1000, h: 344, title: 'NestJS app' },
  { x: 220, y: 382, w: 1000, h: 96, title: 'MongoDB' },
];

const taps = STORES.map((m) => MX[m] - TAP);
export const bus = {
  rail: `M${taps[0] - 28} ${BUS_Y}H${MX.orders + MOD_W / 2}`,
  taps: taps.map((x) => ({ x, d: `M${x} ${MOD_BOTTOM}V${BUS_Y}` })),
  label: { x: taps[0] - 40, y: BUS_Y + 4 },
  /** gaps in the rail where db lines cross over it */
  hops: STORES.map((m) => `M${MX[m] + TAP} ${BUS_Y - 8}V${BUS_Y + 8}`),
};

export const note = { x: 510, y: 157, text: 'public routes skip the guard' };

/** Polyline points of a forward edge id. */
function points(id: string): Pt[] {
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
  throw new Error(`Unknown edge: ${id}`);
}

/** Points of a route hop, honouring a leading "~". */
export const edgePoints = (hop: string): Pt[] =>
  hop[0] === '~' ? points(hop.slice(1)).reverse() : points(hop);

export const edgePath = (hop: string) => 'M' + edgePoints(hop).join('L');

/** The two nodes a hop connects, in travel order. */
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

/** Static wiring drawn under everything (bus edges are drawn on use). */
export const wires = ['c-g', 'g-p', 'c-p', 'auth-users', ...MODULES.map((m) => `p-${m}`), ...STORES.map((m) => `db:${m}`)];

/** A route flattened into one polyline with cumulative lengths. */
export function track(route: string[]) {
  const pts: Pt[] = route.flatMap(edgePoints);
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
