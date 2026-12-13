<script lang="ts">
  /*
   * The system diagram and its playback engine. The markup is static and
   * server-rendered; packets only move client-side, in a rAF loop that runs
   * while something travels. `step` and `playing` are bound by the shell.
   */
  import { untrack } from 'svelte';
  import type { Flow, Outcome, PacketKind, Step } from '../lib/types';
  import { edgeEnds, edgePath, pointAt, track, type Layout } from '../lib/diagram';

  let {
    flow,
    outcome,
    layout: L,
    step = $bindable(0),
    playing = $bindable(false),
    progress = $bindable(0),
  }: { flow: Flow; outcome: Outcome; layout: Layout; step: number; playing: boolean; progress?: number } = $props();

  // Pacing: slow enough to follow one packet with your eyes. A step with
  // several beats takes as long as it needs; nothing is sped up to fit.
  const SPEED = 0.32; // units per ms
  const MIN = 750, MAX = 1900; // ms per packet journey
  const STAGGER = 320; // between packets of one beat
  const LINGER = 450; // a packet rests at its target before fading
  const FADE = 220;
  const GAP = 120; // after a beat has faded, before the next one starts
  const WORK = 1300; // a step with no packets
  const HOLD = 1600; // pause on a finished step before auto-advancing

  /** Ease in and out, so a packet's start and arrival are easy to see. */
  const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);

  /* ---- node / edge states ---- */
  function touch(s: Step | undefined, set: Set<string>) {
    for (const beat of s?.beats ?? [])
      for (const p of beat)
        for (const hop of p.route) {
          set.add(hop.replace(/^~/, ''));
          for (const n of edgeEnds(hop)) set.add(n);
        }
    if (s?.focus) set.add(s.focus);
    return set;
  }
  const active = $derived(touch(outcome.steps[step], new Set()));
  const trail = $derived.by(() => {
    const set = new Set<string>();
    for (const s of outcome.steps.slice(0, step)) touch(s, set);
    return set;
  });
  const skipped = $derived(new Set(flow.guarded ? ['c-p'] : ['guard', 'c-g', 'g-p']));
  const stateOf = (id: string) =>
    active.has(id) ? 'active' : trail.has(id) ? 'trail' : skipped.has(id) ? 'skipped' : 'idle';

  const busEdges = $derived([
    ...new Set(
      outcome.steps.flatMap((s) => s.beats.flat().flatMap((p) => p.route.map((h) => h.replace(/^~/, '')))),
    ),
  ].filter((id) => id.startsWith('bus:')));

  const label = $derived(
    `${flow.method} ${flow.path}, ${outcome.label}: Client → ${flow.guarded ? 'AuthGuard → ' : ''}ValidationPipe → ${flow.module} module, with the event bus and MongoDB collections`,
  );

  // Packet pills: bigger in the wide layout, which is drawn scaled down.
  const PF = $derived(L.kind === 'wide' ? 15 : 13); // label font size
  const PH = $derived(L.kind === 'wide' ? 26 : 22); // pill height
  const LF = $derived(L.kind === 'wide' ? 16 : 12); // caps label font size
  // a label's backing plate, so wiring never runs through its letters
  const plate = (text: string) => text.length * LF * 0.73 + 8;

  /* ---- playback ---- */
  interface Live { label: string; kind: PacketKind; w: number; x: number; y: number; o: number }
  let live = $state<Live[]>([]);
  let busy = $state(false);
  let doneFor = $state.raw<Step | null>(null);
  const done = $derived(doneFor !== null && doneFor === outcome.steps[step]);

  function run(s: Step) {
    const plan: { tr: ReturnType<typeof track>; start: number; end: number; gone: number }[] = [];
    const items: Live[] = [];
    let t = 0;
    for (const beat of s.beats) {
      let end = t;
      const first = plan.length;
      beat.forEach((p, i) => {
        if (!p.route.length) return;
        const tr = track(L, p.route);
        const start = t + i * STAGGER;
        const arrive = start + Math.min(MAX, Math.max(MIN, tr.len / SPEED));
        end = Math.max(end, arrive);
        plan.push({ tr, start, end: arrive, gone: 0 });
        const [x, y] = tr.pts[0];
        items.push({ label: p.label, kind: p.kind, w: p.label.length * PF * 0.6 + 34, x, y, o: 0 });
      });
      for (const p of plan.slice(first)) p.gone = end + LINGER;
      // beats play one after another: the next starts once this one has gone
      t = end + LINGER + FADE + GAP;
    }
    const total = plan.length ? Math.max(...plan.map((p) => p.gone)) + FADE : WORK;

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const placed: Live[] = [];
      items.forEach((it, i) => {
        // rest just short of the target, so the pill doesn't cover its label
        const tr = plan[i].tr;
        let [x, y] = pointAt(tr, Math.max(0, tr.len - PH / 2 - 8));
        // stack pills that would land on top of each other
        while (placed.some((q) => Math.abs(q.y - y) < PH && Math.abs(q.x - x) < (q.w + it.w) / 2)) y += PH + 2;
        placed.push({ ...it, x, y, o: 1 });
      });
      live = placed;
      doneFor = s;
      progress = 1;
      return () => (live = []);
    }

    live = items;
    busy = true;
    progress = 0;
    let raf = 0, t0 = -1;
    const frame = (now: number) => {
      if (t0 < 0) t0 = now;
      const t = now - t0;
      plan.forEach((p, i) => {
        const it = live[i];
        const k = ease(Math.min(1, Math.max(0, (t - p.start) / (p.end - p.start))));
        [it.x, it.y] = pointAt(p.tr, k * p.tr.len);
        it.o = t < p.start ? 0 : t < p.gone ? 1 : Math.max(0, 1 - (t - p.gone) / FADE);
      });
      progress = Math.min(1, t / total);
      if (t < total) raf = requestAnimationFrame(frame);
      else {
        raf = 0;
        live = [];
        busy = false;
        doneFor = s;
        progress = 1;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      live = [];
      busy = false;
    };
  }

  // Re-run whenever the flow, outcome, step or layout changes; cleanup cancels.
  $effect(() => {
    flow.id;
    L;
    const s = outcome.steps[step];
    if (s) return untrack(() => run(s));
  });

  // Auto-advance once the current step has finished.
  $effect(() => {
    if (!playing || !done) return;
    if (step >= outcome.steps.length - 1) {
      playing = false;
      return;
    }
    const id = setTimeout(() => (step += 1), HOLD);
    return () => clearTimeout(id);
  });
</script>

<svg
  viewBox="0 0 {L.W} {L.H}"
  role="img"
  aria-label={label}
  data-layout={L.kind}
  data-step={step}
  data-busy={busy || undefined}
>
  <g aria-hidden="true">
    {#each L.containers as c (c.title)}
      <rect class="zone" x={c.x} y={c.y} width={c.w} height={c.h} rx="6" />
      <rect class="plate" x={c.tx - 4} y={c.ty - LF} width={plate(c.title)} height={LF + 5} />
      <text class="zone-title" x={c.tx} y={c.ty}>{c.title}</text>
    {/each}

    {#if L.bus}
      <g class="bus" data-node="bus" data-state={stateOf('bus')}>
        <path class="rail" d={L.bus.rail} />
        {#each L.bus.taps as tap (tap.x)}
          <path class="edge" d={tap.d} />
          <circle cx={tap.x} cy={L.bus.y} r="4" />
        {/each}
        {#each L.bus.hops as d (d)}<path class="halo" {d} />{/each}
      </g>
      {#each busEdges as id (id)}
        <path class="edge bus-edge" data-edge={id} data-state={stateOf(id)} d={edgePath(L, id)} />
      {/each}
    {/if}
    {#if L.bus}
      <rect class="plate" x={L.bus.label.x - plate('EVENT BUS') + 4} y={L.bus.label.y - LF} width={plate('EVENT BUS')} height={LF + 5} />
      <text class="bus-label" x={L.bus.label.x} y={L.bus.label.y} data-state={stateOf('bus')}>EVENT BUS</text>
    {/if}
    {#each L.wires as id (id)}
      <path class="edge" class:dashed={id === 'c-p' && L.kind === 'wide'} data-edge={id} data-state={stateOf(id)} d={edgePath(L, id)} />
    {/each}
    {#if L.note}
      <text class="note" x={L.note.x} y={L.note.y} data-state={stateOf('c-p')}>{L.note.text}</text>
    {/if}

    {#each L.boxes as b (b.id)}
      <g class="node" data-node={b.id} data-state={stateOf(b.id)}>
        <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="4" />
        <text class="label" x={b.x + b.w / 2} y={b.y + b.h / 2 + (b.sub ? -3 : 5)}>{b.label}</text>
        {#if b.sub}<text class="sub" x={b.x + b.w / 2} y={b.y + b.h / 2 + 15}>{b.sub}</text>{/if}
      </g>
    {/each}
    {#each L.stores as s (s.id)}
      <g class="node" data-node={s.id} data-state={stateOf(s.id)}>
        <path d={s.body} />
        <path class="rim" d={s.rim} />
        <text class="label db" x={s.x} y={s.y}>{s.label}</text>
      </g>
    {/each}

    {#each live as p, i (i)}
      <g class="packet" data-kind={p.kind} transform="translate({p.x} {p.y})" opacity={p.o}>
        <rect x={-p.w / 2} y={-PH / 2} width={p.w} height={PH} rx={PH / 2} />
        <!-- a shape per kind, so colour is never the only cue -->
        <g class="mark" transform="translate({-p.w / 2 + 13} 0)">
          {#if p.kind === 'req'}<circle r="3.5" />
          {:else if p.kind === 'res'}<path d="M-4 0L3 -4.5V4.5Z" />
          {:else if p.kind === 'evt'}<path d="M0 -4.5L4.5 0L0 4.5L-4.5 0Z" />
          {:else if p.kind === 'db'}<rect x="-3.5" y="-4" width="7" height="8" rx="1" />
          {:else}<path class="x" d="M-3.5 -3.5L3.5 3.5M3.5 -3.5L-3.5 3.5" />{/if}
        </g>
        <text x="8" y={PF * 0.34} style:font-size="{PF}px">{p.label}</text>
      </g>
    {/each}
  </g>
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
    font-family: var(--mono);
    fill: var(--ink);
  }
  .zone {
    fill: none;
    stroke: var(--line);
    stroke-width: 1.5;
  }
  /* labels sit on top of wiring: plates and halos in the sheet's colour */
  .plate {
    fill: var(--bg);
  }
  .note {
    paint-order: stroke;
    stroke: var(--bg);
    stroke-width: 5px;
    stroke-linejoin: round;
  }
  .zone-title {
    fill: var(--muted);
    font-size: 16px;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  .edge {
    fill: none;
    stroke: var(--edge);
    stroke-width: 1.5;
    stroke-linejoin: round;
  }
  .dashed {
    stroke-dasharray: 4 5;
  }
  .halo {
    fill: none;
    stroke: var(--bg);
    stroke-width: 9;
  }
  /* where the request has been: bone white; where it is now: orange */
  .edge[data-state='trail'] {
    stroke: var(--node);
    stroke-width: 2;
  }
  .edge[data-state='active'] {
    stroke: var(--accent);
    stroke-width: 3;
    filter: drop-shadow(0 0 4px rgb(255 138 42 / 0.45));
  }
  .bus-edge {
    stroke: none;
  }
  .bus-edge[data-state='active'],
  .bus-edge[data-state='trail'] {
    stroke: var(--evt);
    stroke-dasharray: 8 4;
    filter: none;
  }
  [data-state='skipped'] {
    opacity: 0.3;
  }
  .note {
    fill: var(--muted);
    font-size: 15px;
    text-anchor: middle;
  }
  .rail {
    fill: none;
    stroke: color-mix(in srgb, var(--evt) 55%, var(--bg));
    stroke-width: 4;
    stroke-linecap: round;
    stroke-dasharray: 10 5;
  }
  .bus circle,
  .bus-label {
    fill: var(--evt);
  }
  .bus-label {
    text-anchor: end;
    font-size: 16px;
    font-weight: 600;
    letter-spacing: 0.12em;
  }
  .bus[data-state='active'] .rail {
    stroke: var(--evt);
  }
  .node rect,
  .node path {
    fill: var(--bg);
    stroke: var(--edge);
    stroke-width: 1.5;
    transition: fill var(--medium), stroke var(--medium);
  }
  .node .rim {
    fill: none;
  }
  .node[data-state='trail'] :is(rect, path) {
    stroke: var(--node);
  }
  .node[data-state='trail'] :is(rect, path:not(.rim)) {
    fill: var(--surface);
  }
  .node[data-state='active'] :is(rect, path) {
    stroke: var(--accent);
    stroke-width: 2.5;
  }
  .node[data-state='active'] :is(rect, path:not(.rim)) {
    fill: var(--accent-tint);
  }
  .label {
    font-size: 17px;
    font-weight: 600;
    text-anchor: middle;
  }
  .db {
    font-size: 16.5px;
    font-weight: 500;
  }
  .sub {
    fill: var(--muted);
    font-size: 15px;
    text-anchor: middle;
  }
  .node[data-state='idle'] .label {
    fill: var(--muted);
  }
  .packet rect {
    fill: var(--kind);
  }
  .packet .mark :is(circle, path, rect) {
    fill: var(--on-kind);
  }
  .packet .mark .x {
    fill: none;
    stroke: var(--on-kind);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .packet text {
    fill: var(--on-kind);
    font-weight: 600;
    text-anchor: middle;
  }
  .packet[data-kind='req'] { --kind: var(--req); }
  .packet[data-kind='res'] { --kind: var(--res); }
  .packet[data-kind='evt'] { --kind: var(--evt); }
  .packet[data-kind='db'] { --kind: var(--db); }
  .packet[data-kind='err'] { --kind: var(--err); }

  /* tall layout: drawn at about 1:1 on a phone, so sizes are real pixels */
  [data-layout='tall'] .label {
    font-size: 14px;
  }
  [data-layout='tall'] .db {
    font-size: 13px;
  }
  [data-layout='tall'] .sub {
    font-size: 13px;
  }
  [data-layout='tall'] .zone-title {
    font-size: 12px;
  }
  [data-layout='tall'] .bus-label {
    font-size: 12px;
  }
</style>
