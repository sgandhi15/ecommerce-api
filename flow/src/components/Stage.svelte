<script lang="ts">
  /*
   * The system diagram and its playback engine. The markup is static and
   * server-rendered; packets only move client-side, in a rAF loop that runs
   * while something travels. `step` and `playing` are bound by the shell.
   */
  import { untrack } from 'svelte';
  import type { Flow, Outcome, PacketKind, Step } from '../lib/types';
  import { H, W, boxes, bus, containers, edgeEnds, edgePath, note, pointAt, stores, track, wires } from '../lib/diagram';

  let {
    flow,
    outcome,
    step = $bindable(0),
    playing = $bindable(false),
  }: { flow: Flow; outcome: Outcome; step: number; playing: boolean } = $props();

  const SPEED = 0.7; // units per ms
  const MIN = 300, MAX = 1000; // ms per packet journey
  const STAGGER = 120; // between packets of one beat
  const GAP = 90; // between beats
  const LINGER = 140; // a packet rests at its target before fading
  const FADE = 160;
  const BUDGET = 1600; // long steps are sped up to fit
  const WORK = 650; // a step with no packets
  const HOLD = 700; // pause before auto-advancing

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
        const tr = track(p.route);
        const start = t + i * STAGGER;
        const arrive = start + Math.min(MAX, Math.max(MIN, tr.len / SPEED));
        end = Math.max(end, arrive);
        plan.push({ tr, start, end: arrive, gone: 0 });
        const [x, y] = tr.pts[0];
        items.push({ label: p.label, kind: p.kind, w: p.label.length * 7.2 + 18, x, y, o: 0 });
      });
      for (const p of plan.slice(first)) p.gone = end + LINGER;
      t = end + GAP;
    }
    let total = plan.length ? Math.max(...plan.map((p) => p.gone)) : 0;
    // Squeeze steps with many beats into the budget (keeps them brisk).
    const k = total > BUDGET ? BUDGET / total : 1;
    for (const p of plan) (p.start *= k), (p.end *= k), (p.gone *= k);
    total = plan.length ? total * k + FADE : WORK;

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const placed: Live[] = [];
      items.forEach((it, i) => {
        let [x, y] = plan[i].tr.pts[plan[i].tr.pts.length - 1];
        // stack pills that would land on top of each other
        while (placed.some((q) => Math.abs(q.y - y) < 22 && Math.abs(q.x - x) < (q.w + it.w) / 2)) y += 24;
        placed.push({ ...it, x, y, o: 1 });
      });
      live = placed;
      doneFor = s;
      return () => (live = []);
    }

    live = items;
    busy = true;
    let raf = 0, t0 = -1;
    const frame = (now: number) => {
      if (t0 < 0) t0 = now;
      const t = now - t0;
      plan.forEach((p, i) => {
        const it = live[i];
        const k = Math.min(1, Math.max(0, (t - p.start) / (p.end - p.start)));
        [it.x, it.y] = pointAt(p.tr, k * p.tr.len);
        it.o = t < p.start ? 0 : t < p.gone ? 1 : Math.max(0, 1 - (t - p.gone) / FADE);
      });
      if (t < total) raf = requestAnimationFrame(frame);
      else {
        raf = 0;
        live = [];
        busy = false;
        doneFor = s;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      live = [];
      busy = false;
    };
  }

  // Re-run whenever the flow, outcome or step changes; cleanup cancels.
  $effect(() => {
    flow.id;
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

<svg viewBox="0 0 {W} {H}" role="img" aria-label={label} data-step={step} data-busy={busy || undefined}>
  <g aria-hidden="true">
    {#each containers as c (c.title)}
      <rect class="zone" x={c.x} y={c.y} width={c.w} height={c.h} rx="16" />
      <text class="zone-title" x={c.x + 20} y={c.y + 28}>{c.title}</text>
    {/each}

    <g class="bus" data-node="bus" data-state={stateOf('bus')}>
      <text x={bus.label.x} y={bus.label.y}>EVENT BUS</text>
      <path class="rail" d={bus.rail} />
      {#each bus.taps as tap (tap.x)}
        <path class="edge" d={tap.d} />
        <circle cx={tap.x} cy="328" r="4.5" />
      {/each}
      {#each bus.hops as d (d)}<path class="halo" {d} />{/each}
    </g>
    {#each busEdges as id (id)}
      <path class="edge bus-edge" data-edge={id} data-state={stateOf(id)} d={edgePath(id)} />
    {/each}
    {#each wires as id (id)}
      <path class="edge" class:dashed={id === 'c-p'} data-edge={id} data-state={stateOf(id)} d={edgePath(id)} />
    {/each}
    <text class="note" x={note.x} y={note.y} data-state={stateOf('c-p')}>{note.text}</text>

    {#each boxes as b (b.id)}
      <g class="node" data-node={b.id} data-state={stateOf(b.id)}>
        <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="10" />
        <text class="label" x={b.x + b.w / 2} y={b.y + b.h / 2 + (b.sub ? -4 : 6)}>{b.label}</text>
        {#if b.sub}<text class="sub" x={b.x + b.w / 2} y={b.y + b.h / 2 + 16}>{b.sub}</text>{/if}
      </g>
    {/each}
    {#each stores as s (s.id)}
      <g class="node" data-node={s.id} data-state={stateOf(s.id)}>
        <path d={s.body} />
        <path class="rim" d={s.rim} />
        <text class="label db" x={s.x} y={s.y}>{s.label}</text>
      </g>
    {/each}

    {#each live as p, i (i)}
      <g class="packet" data-kind={p.kind} transform="translate({p.x} {p.y})" opacity={p.o}>
        <rect x={-p.w / 2} y="-11" width={p.w} height="22" rx="11" />
        <text y="4">{p.label}</text>
      </g>
    {/each}
  </g>
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
    font-family: var(--mono);
    fill: var(--ink);
  }
  .zone {
    fill: var(--inset);
    stroke: var(--line);
    stroke-width: 1.5;
  }
  .zone-title {
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.04em;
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
    stroke: var(--inset);
    stroke-width: 9;
  }
  .edge[data-state='trail'] {
    stroke: var(--trail);
    stroke-width: 2.5;
  }
  .edge[data-state='active'] {
    stroke: var(--accent);
    stroke-width: 3;
  }
  .bus-edge {
    stroke: none;
  }
  .bus-edge[data-state='active'],
  .bus-edge[data-state='trail'] {
    stroke: var(--evt);
  }
  [data-state='skipped'] {
    opacity: 0.35;
  }
  .note {
    fill: var(--muted);
    font-size: 12px;
    text-anchor: middle;
  }
  .rail {
    fill: none;
    stroke: color-mix(in srgb, var(--evt) 72%, var(--inset));
    stroke-width: 6;
    stroke-linecap: round;
  }
  .bus circle,
  .bus text {
    fill: var(--evt);
  }
  .bus text {
    text-anchor: end;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.1em;
  }
  .bus[data-state='active'] .rail {
    stroke: var(--evt);
  }
  .node rect,
  .node path {
    fill: var(--node);
    stroke: var(--node-stroke);
    stroke-width: 1.5;
    transition: fill var(--medium), stroke var(--medium);
  }
  .node .rim {
    fill: none;
  }
  .node[data-state='trail'] :is(rect, path) {
    stroke: var(--trail);
    stroke-width: 2;
  }
  .node[data-state='active'] :is(rect, path) {
    stroke: var(--accent);
    stroke-width: 2.5;
  }
  .node[data-state='active'] :is(rect, path:not(.rim)) {
    fill: color-mix(in srgb, var(--accent) 11%, var(--node));
  }
  .label {
    font-size: 17px;
    font-weight: 600;
    text-anchor: middle;
  }
  .db {
    font-size: 15px;
  }
  .sub {
    fill: var(--muted);
    font-size: 12.5px;
    text-anchor: middle;
  }
  .packet rect {
    fill: var(--kind);
  }
  .packet text {
    fill: var(--on-kind);
    font-size: 12px;
    font-weight: 600;
    text-anchor: middle;
  }
  .packet[data-kind='req'] { --kind: var(--req); }
  .packet[data-kind='res'] { --kind: var(--res); }
  .packet[data-kind='evt'] { --kind: var(--evt); }
  .packet[data-kind='db'] { --kind: var(--db); }
  .packet[data-kind='err'] { --kind: var(--err); }
</style>
