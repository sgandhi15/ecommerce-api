/*
 * Playback engine for the flow diagram: a pausable clock, packets flying
 * along edges, trails, and node highlights. Framework-free: FlowPlayer.svelte
 * renders the diagram and controls, and drives this from its buttons.
 *
 * The diagram must contain <g data-layer="traces|packets|measure"> and one
 * element per node with data-node="<id>" (see Diagram.svelte).
 */
import type { Packet, Step } from './scenarios';
import { VIEW_WIDTH, edgePath, lastNode, packetNodes, parseHop } from './diagram';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface PlayerState {
  /** the current step; -1 = ready, nothing played yet */
  index: number;
  /** the current step's packets have all arrived */
  stepDone: boolean;
  /** a run is in flight (possibly paused) */
  busy: boolean;
  /** the clock is ticking */
  running: boolean;
}

/* timings, in ms of clock time */
const PACKET_SPEED = 0.28; // diagram units per ms: easy to follow by eye
const PACKET_MIN = 800;
const PACKET_MAX = 2400;
const STAGGER = 380; // between packets that leave together
const BEAT_GAP = 220; // between groups of packets
const WORK = 1500; // a step with no packets: a moment of in-node work
const PAUSE_MIN = 900;
/** Autoplay keeps a step up long enough to read it (~28 characters/s). */
const readingTime = (step: Step) => 600 + step.text.length * 35;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

interface Tween {
  start: number;
  duration: number;
  update?: (progress: number) => void;
  resolve: (finished: boolean) => void;
}

interface Point {
  x: number;
  y: number;
}

interface Route {
  total: number;
  pointAt(progress: number): Point;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent: Element,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const key in attrs) node.setAttribute(key, String(attrs[key]));
  parent.appendChild(node);
  return node;
}

export function createPlayer(
  svg: SVGSVGElement,
  onChange: (state: PlayerState) => void,
) {
  const layer = (name: string) =>
    svg.querySelector<SVGGElement>(`[data-layer="${name}"]`)!;
  const traces = layer('traces');
  const packets = layer('packets');
  const measureLayer = layer('measure');
  const nodes = new Map<string, Element>(
    [...svg.querySelectorAll('[data-node]')].map((node) => [
      node.getAttribute('data-node')!,
      node,
    ]),
  );
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---- clock --------------------------------------------------------- */

  let time = 0;
  let running = false;
  let tweens: Tween[] = [];
  let lastFrame = performance.now();
  let frameId = 0;

  function frame(now: number) {
    const delta = Math.min(now - lastFrame, 100);
    lastFrame = now;
    if (running) {
      time += delta;
      for (const tween of tweens.slice()) {
        if (time < tween.start) continue;
        const progress =
          tween.duration <= 0 ? 1 : Math.min(1, (time - tween.start) / tween.duration);
        tween.update?.(progress);
        if (progress >= 1) {
          tweens.splice(tweens.indexOf(tween), 1);
          tween.resolve(true);
        }
      }
    }
    // Only tick while something moves: an idle or paused player costs nothing.
    frameId = running && tweens.length ? requestAnimationFrame(frame) : 0;
  }

  /** Start the clock's frames again (they stop while nothing moves). */
  function wake() {
    if (frameId || !running) return;
    lastFrame = performance.now();
    frameId = requestAnimationFrame(frame);
  }

  /** Resolves true when it finishes, false if it was cancelled. */
  const tween = (duration: number, update?: Tween['update'], delay = 0) =>
    new Promise<boolean>((resolve) => {
      tweens.push({ start: time + delay, duration, update, resolve });
      wake();
    });

  function cancelTweens() {
    const cancelled = tweens;
    tweens = [];
    for (const t of cancelled) t.resolve(false);
  }

  /* ---- routes: a packet's journey across one or more edges ------------ */

  const measured = new Map<string, { path: SVGPathElement; length: number }>();
  function measure(id: string) {
    if (!measured.has(id)) {
      const path = svgEl('path', { d: edgePath(id) }, measureLayer);
      measured.set(id, { path, length: path.getTotalLength() });
    }
    return measured.get(id)!;
  }

  const routes = new Map<string, Route>();
  function getRoute(hops: string[]): Route {
    const key = hops.join(' ');
    const known = routes.get(key);
    if (known) return known;

    type Segment =
      | { path: SVGPathElement; reversed: boolean; length: number }
      | { from: Point; to: Point; length: number };
    const segments: Segment[] = [];
    let cursor: Point | null = null;
    for (const hop of hops) {
      const { id, reversed } = parseHop(hop);
      const { path, length } = measure(id);
      const start = path.getPointAtLength(reversed ? length : 0);
      const end = path.getPointAtLength(reversed ? 0 : length);
      // Consecutive edges meet at a node, not at a point: glide across it.
      if (cursor) {
        const gap = Math.hypot(start.x - cursor.x, start.y - cursor.y);
        if (gap > 1) segments.push({ from: cursor, to: start, length: gap });
      }
      segments.push({ path, reversed, length });
      cursor = end;
    }
    const finish = cursor!;
    const total = segments.reduce((sum, s) => sum + s.length, 0);
    const route: Route = {
      total,
      pointAt(progress) {
        let distance = progress * total;
        for (const segment of segments) {
          if (distance > segment.length && segment !== segments.at(-1)) {
            distance -= segment.length;
            continue;
          }
          const d = Math.min(distance, segment.length);
          if ('path' in segment) {
            return segment.path.getPointAtLength(segment.reversed ? segment.length - d : d);
          }
          const t = segment.length ? d / segment.length : 0;
          return {
            x: segment.from.x + (segment.to.x - segment.from.x) * t,
            y: segment.from.y + (segment.to.y - segment.from.y) * t,
          };
        }
        return finish;
      },
    };
    routes.set(key, route);
    return route;
  }

  /* ---- what is drawn while playing ------------------------------------ */

  /** `kind` is 'live' (the current step) or 'seen' (an earlier one). */
  function addTrace(packet: Packet, kind: 'live' | 'seen') {
    for (const hop of packet.route) {
      const { id, reversed } = parseHop(hop);
      const trace = svgEl(
        'path',
        { class: 'trace', 'data-kind': packet.kind, d: edgePath(id) },
        traces,
      );
      trace.toggleAttribute(`data-${kind}`, true);
      trace.toggleAttribute('data-reversed', reversed);
    }
  }

  function makePacket(packet: Packet) {
    const group = svgEl('g', { class: 'packet', 'data-kind': packet.kind }, packets);
    const rect = svgEl('rect', { y: -11, height: 22, rx: 11 }, group);
    const text = svgEl('text', { y: 4 }, group);
    text.textContent = packet.label;
    const width = Math.ceil(text.getComputedTextLength()) + 18;
    rect.setAttribute('x', String(-width / 2));
    rect.setAttribute('width', String(width));
    return group;
  }

  function pulse(nodeId: string) {
    const node = nodes.get(nodeId);
    if (!node) return;
    node.removeAttribute('data-hit');
    void node.getBoundingClientRect(); // restart the CSS animation
    node.setAttribute('data-hit', '');
  }

  function flyPacket(packet: Packet, delay: number) {
    const route = getRoute(packet.route);
    const still = reducedMotion.matches;
    const duration = still
      ? PACKET_MIN
      : Math.min(PACKET_MAX, Math.max(PACKET_MIN, route.total / PACKET_SPEED));
    let group: SVGGElement | null = null;
    return tween(
      duration,
      (progress) => {
        if (!group) {
          group = makePacket(packet);
          addTrace(packet, 'live');
        }
        const point = route.pointAt(still ? 0.5 : ease(progress));
        group.setAttribute('transform', `translate(${point.x} ${point.y})`);
        // Fade at both ends so the label never sits on top of a node's name.
        if (!still) {
          const edge = Math.min(progress, 1 - progress) / 0.1;
          group.setAttribute('opacity', String(Math.min(1, edge)));
        }
        if (progress >= 1) {
          group.remove();
          pulse(lastNode(packet.route));
        }
      },
      delay,
    );
  }

  /* ---- player state ---------------------------------------------------- */

  let steps: Step[] = [];
  let index = -1;
  let stepDone = false;
  let busy = false;
  let auto = false; // keep playing into the next step
  let runId = 0;

  const lastIndex = () => steps.length - 1;
  const isFinished = () => !busy && stepDone && index === lastIndex();
  const emit = () => onChange({ index, stepDone, busy, running });

  function clearMotion() {
    cancelTweens();
    traces.replaceChildren();
    packets.replaceChildren();
    for (const node of nodes.values()) node.removeAttribute('data-hit');
  }

  /** Highlight the nodes of the current step, and dim-mark earlier ones. */
  function paintNodes() {
    const seen = new Set<string>();
    const active = new Set<string>();
    steps.forEach((step, i) => {
      if (i > index) return;
      const target = i === index ? active : seen;
      for (const packet of step.beats.flat()) {
        for (const node of packetNodes(packet.route)) target.add(node);
      }
      if (step.focus) target.add(step.focus);
    });
    const current = steps[index];
    for (const [id, node] of nodes) {
      node.toggleAttribute('data-active', active.has(id));
      node.toggleAttribute('data-seen', seen.has(id) && !active.has(id));
      node.toggleAttribute('data-working', !!current && current.focus === id && !stepDone);
    }
  }

  /** When the diagram scrolls sideways (narrow screens), keep the action in view. */
  function followActive() {
    const scroller = svg.parentElement!;
    if (scroller.scrollWidth <= scroller.clientWidth + 1) return;
    const boxes = [...svg.querySelectorAll<SVGGraphicsElement>('[data-node][data-active]')].map(
      (node) => node.getBBox(),
    );
    if (!boxes.length) return;
    const left = Math.min(...boxes.map((box) => box.x));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const scale = svg.getBoundingClientRect().width / VIEW_WIDTH;
    scroller.scrollTo({
      left: ((left + right) / 2) * scale - scroller.clientWidth / 2,
      behavior: reducedMotion.matches ? 'auto' : 'smooth',
    });
  }

  function enterStep(i: number) {
    clearMotion();
    index = i;
    stepDone = false;
    // Leave a faint trail of everything that happened before this step.
    for (const step of steps.slice(0, i)) {
      for (const packet of step.beats.flat()) addTrace(packet, 'seen');
    }
    paintNodes();
    followActive();
    emit();
  }

  async function playStep(step: Step) {
    if (!step.beats.length) return tween(WORK);
    for (const beat of step.beats) {
      const arrived = await Promise.all(
        beat.map((packet, i) => flyPacket(packet, i * STAGGER)),
      );
      if (arrived.includes(false)) return false;
      if (!(await tween(BEAT_GAP))) return false;
    }
    return true;
  }

  async function run(from: number) {
    const id = ++runId;
    busy = true;
    running = true;
    for (let i = from; i <= lastIndex(); i++) {
      enterStep(i);
      const shownAt = time;
      const completed = await playStep(steps[i]);
      if (!completed || id !== runId) return;
      stepDone = true;
      paintNodes();
      emit();
      if (!auto || i === lastIndex()) break;
      const pause = Math.max(PAUSE_MIN, readingTime(steps[i]) - (time - shownAt));
      if (!(await tween(pause)) || id !== runId) return;
    }
    busy = false;
    running = false;
    emit();
  }

  /* ---- controls --------------------------------------------------------- */

  /** Back to the ready state, before the first step. */
  function reset() {
    runId++;
    clearMotion();
    index = -1;
    busy = false;
    stepDone = false;
    running = false;
    paintNodes();
    emit();
  }

  function playPause() {
    if (busy) {
      running = !running;
      if (running) {
        auto = true;
        wake();
      }
      emit();
      return;
    }
    if (isFinished()) reset();
    auto = true;
    void run(stepDone ? index + 1 : Math.max(index, 0));
  }

  function goTo(i: number) {
    if (i < 0) return reset();
    auto = false;
    void run(Math.min(i, lastIndex()));
  }

  return {
    /** Show another outcome (or operation), from its first step. */
    load(next: Step[]) {
      steps = next;
      reset();
    },
    playPause,
    goTo,
    next: () => {
      if (index < lastIndex()) goTo(index + 1);
    },
    previous: () => goTo(index - 1),
    reset,
    destroy() {
      runId++;
      cancelAnimationFrame(frameId);
      cancelTweens();
    },
  };
}

export type Player = ReturnType<typeof createPlayer>;
