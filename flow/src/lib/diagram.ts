/*
 * The system diagram: geometry (SVG user units, viewBox 1240 x 494), the
 * shapes to draw, and the edge notation packets travel along.
 *
 * Edge ids (see src/data/scenarios.js):
 *   c-g  c-p  g-p  auth-users  p-<module>  db:<module>  bus:<from>><to>
 * A leading "~" in a packet route travels the edge backwards.
 */

export const VIEW_WIDTH = 1240;
export const VIEW_HEIGHT = 494;

const HTTP_Y = 85; // centre line of client -> guard -> pipe
const RAIL_Y = 172; // the router's horizontal rail
const MOD = { y: 212, w: 130, h: 64 };
const MOD_BOTTOM = MOD.y + MOD.h;
const BUS_Y = 328; // the event bus rail
const BUS_HOP = 8; // radius of the bridge a db line makes over the rail
const TAP = 36; // bus tap sits left of a module's centre, db line right
const DB_ZONE = { x: 220, y: 382, w: 1000, h: 96 };
const DB_TOP = DB_ZONE.y + 24;

const MODULE_X: Record<string, number> = {
  app: 327,
  auth: 483,
  users: 639,
  products: 795,
  carts: 951,
  orders: 1107,
};
const MODULE_LABEL: Record<string, string> = {
  app: 'App',
  auth: 'Auth',
  users: 'Users',
  products: 'Products',
  carts: 'Carts',
  orders: 'Orders',
};
const BUS_MODULES = ['users', 'products', 'carts', 'orders'];

const BOX = {
  client: { x: 30, y: 56, w: 150, h: 58 },
  guard: { x: 430, y: 56, w: 160, h: 58 },
  pipe: { x: 690, y: 56, w: 170, h: 58 },
};
const PIPE_X = BOX.pipe.x + BOX.pipe.w / 2;

/** SVG path for an edge id. */
export function edgePath(id: string): string {
  if (id === 'c-g') return `M180 ${HTTP_Y} H430`;
  if (id === 'g-p') return `M590 ${HTTP_Y} H690`;
  if (id === 'c-p') {
    return `M180 ${HTTP_Y} H372 C402 ${HTTP_Y} 402 134 432 134 H588 C618 134 618 ${HTTP_Y} 648 ${HTTP_Y} H690`;
  }
  if (id === 'auth-users') {
    const y = MOD.y + MOD.h / 2;
    return `M${MODULE_X.auth + MOD.w / 2} ${y} H${MODULE_X.users - MOD.w / 2}`;
  }
  let match;
  if ((match = /^p-(\w+)$/.exec(id))) {
    return `M${PIPE_X} ${BOX.pipe.y + BOX.pipe.h} V${RAIL_Y} H${MODULE_X[match[1]]} V${MOD.y}`;
  }
  if ((match = /^db:(\w+)$/.exec(id))) {
    // Hops over the bus rail: the line crosses it without connecting.
    return `M${MODULE_X[match[1]] + TAP} ${MOD_BOTTOM} V${BUS_Y - BUS_HOP} a${BUS_HOP} ${BUS_HOP} 0 0 1 0 ${BUS_HOP * 2} V${DB_TOP}`;
  }
  if ((match = /^bus:(\w+)>(\w+)$/.exec(id))) {
    return `M${MODULE_X[match[1]] - TAP} ${MOD_BOTTOM} V${BUS_Y} H${MODULE_X[match[2]] - TAP} V${MOD_BOTTOM}`;
  }
  throw new Error(`Unknown edge: ${id}`);
}

/** The two diagram nodes an edge connects, in forward order. */
function edgeEnds(id: string): [string, string] {
  if (id === 'c-g') return ['client', 'guard'];
  if (id === 'g-p') return ['guard', 'pipe'];
  if (id === 'c-p') return ['client', 'pipe'];
  if (id === 'auth-users') return ['auth', 'users'];
  let match;
  if ((match = /^p-(\w+)$/.exec(id))) return ['pipe', match[1]];
  if ((match = /^db:(\w+)$/.exec(id))) return [match[1], id];
  if ((match = /^bus:(\w+)>(\w+)$/.exec(id))) return [match[1], match[2]];
  throw new Error(`Unknown edge: ${id}`);
}

export const parseHop = (hop: string) =>
  hop[0] === '~'
    ? { id: hop.slice(1), reversed: true }
    : { id: hop, reversed: false };

/* ---- what to draw ------------------------------------------------------ */

export interface BoxNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sub?: string;
  module?: boolean;
}

export interface CollectionNode {
  id: string;
  label: string;
  /** body outline, and the front rim of the top ellipse */
  shape: string;
  rim: string;
  labelX: number;
  labelY: number;
}

export const containers = [
  { x: 220, y: 16, w: 1000, h: 344, title: 'NestJS app' },
  { ...DB_ZONE, title: 'MongoDB' },
];

export const boxes: BoxNode[] = [
  { id: 'client', ...BOX.client, label: 'Client' },
  { id: 'guard', ...BOX.guard, label: 'AuthGuard', sub: 'verifies the JWT' },
  { id: 'pipe', ...BOX.pipe, label: 'ValidationPipe', sub: 'checks the body' },
  ...Object.keys(MODULE_X).map((module) => ({
    id: module,
    x: MODULE_X[module] - MOD.w / 2,
    y: MOD.y,
    w: MOD.w,
    h: MOD.h,
    label: MODULE_LABEL[module],
    module: true,
  })),
];

export const collections: CollectionNode[] = BUS_MODULES.map((module) => {
  const cx = MODULE_X[module] + TAP;
  const rx = 56;
  const ry = 9;
  const height = 50;
  return {
    id: `db:${module}`,
    label: module,
    shape: `M${cx - rx} ${DB_TOP + ry} a${rx} ${ry} 0 0 1 ${rx * 2} 0 v${height - ry * 2} a${rx} ${ry} 0 0 1 ${-rx * 2} 0 z`,
    rim: `M${cx - rx} ${DB_TOP + ry} a${rx} ${ry} 0 0 0 ${rx * 2} 0`,
    labelX: cx,
    labelY: DB_TOP + 39,
  };
});

/** Static wiring, drawn faint; traces light it up as packets travel. */
export const edges = [
  'c-g',
  'g-p',
  'c-p',
  'auth-users',
  ...Object.keys(MODULE_X).map((module) => `p-${module}`),
  ...BUS_MODULES.map((module) => `db:${module}`),
].map((id) => ({ id, d: edgePath(id), dashed: id === 'c-p' }));

const busTaps = BUS_MODULES.map((module) => MODULE_X[module] - TAP);
export const bus = {
  label: { x: busTaps[0] - 40, y: BUS_Y + 4 },
  rail: `M${busTaps[0] - 28} ${BUS_Y} H${MODULE_X.orders + MOD.w / 2}`,
  taps: busTaps.map((x) => ({ x, y: BUS_Y, d: `M${x} ${MOD_BOTTOM} V${BUS_Y}` })),
};

export const edgeNote = { x: 510, y: 151, text: 'public routes skip the guard' };

/** Every diagram node a packet touches, in travel order. */
export function packetNodes(route: string[]): string[] {
  const nodes: string[] = [];
  for (const hop of route) {
    const { id, reversed } = parseHop(hop);
    const ends = edgeEnds(id);
    if (reversed) ends.reverse();
    nodes.push(...ends);
    if (id.startsWith('bus:')) nodes.push('bus');
  }
  return nodes;
}

export function lastNode(route: string[]): string {
  const { id, reversed } = parseHop(route.at(-1)!);
  return edgeEnds(id)[reversed ? 0 : 1];
}
