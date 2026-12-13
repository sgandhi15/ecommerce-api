<script lang="ts">
  import { onMount } from 'svelte';
  import type { Flow } from '../lib/types';
  import { flows, DEFAULT_FLOW } from '../data/flows';
  import Sidebar from './Sidebar.svelte';
  import Outcomes from './Outcomes.svelte';
  import Stage from './Stage.svelte';
  import Caption from './Caption.svelte';
  import Controls from './Controls.svelte';

  const byId = new Map(flows.map((f) => [f.id, f]));
  const fallback = byId.get(DEFAULT_FLOW) ?? flows[0];

  let flow: Flow = $state(fallback);
  let outcomeId = $state(fallback.outcomes[0].id);
  let step = $state(0);
  let playing = $state(false);
  const outcome = $derived(flow.outcomes.find((o) => o.id === outcomeId) ?? flow.outcomes[0]);
  const last = $derived(outcome.steps.length - 1);

  // Autoplay on every switch, except for people who asked for less motion.
  const autoplay = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

  function show(f: Flow, oid: string | undefined, writeHash: boolean) {
    flow = f;
    outcomeId = f.outcomes.some((o) => o.id === oid) ? oid! : f.outcomes[0].id;
    step = 0;
    playing = autoplay();
    if (writeHash) {
      const h = outcomeId === f.outcomes[0].id ? f.id : `${f.id}/${outcomeId}`;
      history.replaceState(null, '', `#${h}`);
    }
  }

  function fromHash(write: boolean) {
    const [id, oid] = decodeURIComponent(location.hash.slice(1)).split('/');
    const f = byId.get(id);
    show(f ?? fallback, oid, write && !!id && (!f || !oid || !f.outcomes.some((o) => o.id === oid)));
  }

  onMount(() => {
    fromHash(true);
    const onHash = () => fromHash(true);
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  });

  const go = (i: number) => ((step = Math.max(0, Math.min(last, i))), (playing = false));
  function toggle() {
    if (!playing && step >= last) step = 0;
    playing = !playing;
  }
  const restart = () => ((step = 0), (playing = true));

  // Page shortcuts; widgets that own arrows/Space keep them.
  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement;
    if (t.closest?.('[role=listbox],[role=radiogroup],[role=toolbar],input,textarea,select')) return;
    if (e.key === ' ') {
      if (t.closest?.('button,a')) return;
      toggle();
    } else if (e.key === 'ArrowLeft') go(step - 1);
    else if (e.key === 'ArrowRight') go(step + 1);
    else return;
    e.preventDefault();
  }

  const kinds = [
    ['req', 'Request'],
    ['res', 'Response'],
    ['evt', 'Event'],
    ['db', 'Database'],
    ['err', 'Error'],
  ];
</script>

<svelte:window {onkeydown} />

<div class="app">
  <header class="top">
    <h1>How a request moves through the Ecommerce API</h1>
    <ul class="legend" aria-label="Packet kinds">
      {#each kinds as [k, label] (k)}
        <li><i style:background="var(--{k})"></i>{label}</li>
      {/each}
    </ul>
  </header>

  <Sidebar {flows} current={flow.id} />

  <main class="main">
    <div class="head">
      <div class="endpoint">
        <h2><span class="m" data-m={flow.method}>{flow.method}</span> {flow.path}</h2>
        {#if flow.guarded}<span class="badge">JWT required</span>{/if}
      </div>
      <Outcomes outcomes={flow.outcomes} value={outcome.id} onselect={(id) => show(flow, id, true)} />
    </div>

    <div class="stage">
      <Stage {flow} {outcome} bind:step bind:playing />
    </div>

    <div class="foot">
      <Caption {outcome} {step} />
      <Controls {step} count={outcome.steps.length} {playing} {go} {toggle} {restart} />
    </div>
  </main>
</div>
