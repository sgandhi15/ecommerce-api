<script lang="ts">
  import { onMount } from 'svelte';
  import type { Flow } from '../lib/types';
  import { flows, DEFAULT_FLOW } from '../data/flows';
  import { tall, wide } from '../lib/diagram';
  import { nn, statusText } from '../lib/http';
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
  let progress = $state(0);
  const outcome = $derived(flow.outcomes.find((o) => o.id === outcomeId) ?? flow.outcomes[0]);
  const last = $derived(outcome.steps.length - 1);
  const sheetNo = $derived(flows.findIndex((f) => f.id === flow.id) + 1);

  // Below 1024px the diagram turns portrait and shows only this endpoint's
  // slice of the system. The server renders the wide one; on a phone the
  // stage stays hidden until the tall one has replaced it (app.css).
  // The endpoint drawer only exists below 1280px (the sidebar's breakpoint).
  const NARROW = '(max-width: 1023px)';
  const SIDEBAR = '(min-width: 1280px)';
  let narrow = $state(false);
  let dockH = $state(0); // the docked callout + player on a phone
  let ready = $state(false);
  const layout = $derived(narrow ? tall(flow) : wide);

  let sheet: HTMLDialogElement;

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
    const mq = matchMedia(NARROW), wideMq = matchMedia(SIDEBAR);
    const onMq = () => {
      narrow = mq.matches;
      if (wideMq.matches && sheet?.open) sheet.close();
    };
    onMq();
    ready = true;
    mq.addEventListener('change', onMq);
    wideMq.addEventListener('change', onMq);

    fromHash(true);
    const onHash = () => {
      fromHash(true);
      if (sheet?.open) sheet.close();
    };
    addEventListener('hashchange', onHash);
    return () => {
      removeEventListener('hashchange', onHash);
      mq.removeEventListener('change', onMq);
      wideMq.removeEventListener('change', onMq);
    };
  });

  const go = (i: number) => ((step = Math.max(0, Math.min(last, i))), (playing = false));
  // One button: plays, pauses, and replays from the top once at the end.
  function toggle() {
    if (!playing && step >= last) step = 0;
    playing = !playing;
  }

  // Page shortcuts; widgets that own arrows/Space keep them.
  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement;
    if (t.closest?.('[role=listbox],[role=radiogroup],[role=toolbar],dialog,input,textarea,select')) return;
    if (e.key === ' ') {
      if (t.closest?.('button,a')) return;
      toggle();
    } else if (e.key === 'ArrowLeft') go(step - 1);
    else if (e.key === 'ArrowRight') go(step + 1);
    else return;
    e.preventDefault();
  }

  function openSheet() {
    sheet.showModal();
    sheet.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'center' });
  }

  // Picking the endpoint that is already showing changes no hash: close anyway.
  function onsheetclick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    if (t === sheet || t.closest('a')) sheet.close();
  }

  const kinds = [
    ['req', 'request'],
    ['res', 'response'],
    ['evt', 'event'],
    ['db', 'database'],
    ['err', 'error'],
  ];
</script>

<svelte:window {onkeydown} />

{#snippet mark(k: string)}
  <svg class="k" viewBox="-6 -6 12 12" aria-hidden="true" style:--k="var(--{k})">
    {#if k === 'req'}<circle r="4" />
    {:else if k === 'res'}<path d="M-4.5 0L4 -5V5Z" />
    {:else if k === 'evt'}<path d="M0 -5L5 0L0 5L-5 0Z" />
    {:else if k === 'db'}<rect x="-4" y="-4.5" width="8" height="9" rx="1" />
    {:else}<path class="x" d="M-4 -4L4 4M4 -4L-4 4" />{/if}
  </svg>
{/snippet}

{#snippet legend()}
  <ul class="legend" aria-label="Packet kinds">
    {#each kinds as [k, label] (k)}
      <li style:color="var(--{k})">{@render mark(k)}{label}</li>
    {/each}
  </ul>
{/snippet}

<div class="app" data-ready={ready || undefined}>
  <header class="top">
    <h1>Ecommerce API <span>/ request flow</span></h1>
    <p class="sheet-no" aria-hidden="true">Sheet {nn(sheetNo)} / {nn(flows.length)}</p>
  </header>

  <div class="side-wrap">
    <Sidebar {flows} current={flow.id} />
  </div>

  <main class="main" style:--dock-h={narrow && dockH ? `${dockH}px` : undefined}>
    <div class="head">
      <button type="button" class="picker" aria-haspopup="dialog" onclick={openSheet}>
        <span class="m" data-m={flow.method}>{flow.method === 'DELETE' ? 'DEL' : flow.method}</span>
        <span class="pp">
          <span class="path">{flow.path}</span>
          <span class="nm">{flow.name}</span>
        </span>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
        <span class="vh">Change endpoint</span>
      </button>
      <div class="endpoint">
        <h2><span class="m" data-m={flow.method}>{flow.method}</span> {flow.path}</h2>
        <p class="nm">{flow.name} · {flow.guarded ? 'JWT required' : 'public'}</p>
      </div>
      <Outcomes outcomes={flow.outcomes} value={outcome.id} onselect={(id) => show(flow, id, true)} />
    </div>

    <div class="stage">
      <Stage {flow} {outcome} {layout} bind:step bind:playing bind:progress />
    </div>
    <div class="legend-inline">{@render legend()}</div>

    <div class="foot">
      <div class="now" bind:clientHeight={dockH}>
        <Caption {outcome} {step} {go} />
        <Controls {step} count={outcome.steps.length} {playing} {progress} {go} {toggle} />
      </div>
      <dl class="titleblock">
        <div><dt>Endpoint</dt><dd>{flow.method} {flow.path}</dd></div>
        <div><dt>Guard</dt><dd>{flow.guarded ? 'AuthGuard · JWT' : 'none (public)'}</dd></div>
        <div><dt>Outcome</dt><dd>{statusText(outcome.status)}</dd></div>
        <div><dt>Module</dt><dd>{flow.module}</dd></div>
        <div class="wide"><dt>Legend</dt><dd>{@render legend()}</dd></div>
      </dl>
    </div>
  </main>
</div>

<dialog class="sheet" bind:this={sheet} aria-label="Endpoints" onclick={onsheetclick}>
  <div class="sheet-head">
    <p>Endpoints</p>
    <button type="button" class="close" aria-label="Close" onclick={() => sheet.close()}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
    </button>
  </div>
  <Sidebar {flows} current={flow.id} />
</dialog>
