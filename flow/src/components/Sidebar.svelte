<script lang="ts">
  import { Toolbar, ToolbarLink } from '@ui-sdk/svelte/toolbar';
  import type { Flow } from '../lib/types';

  // Real links: a click or Enter changes the hash, and App follows hashchange.
  let { flows, current }: { flows: Flow[]; current: string } = $props();

  // Keep the data's group order.
  const groups = [...new Set(flows.map((f) => f.group))].map((g) => ({
    g,
    items: flows.filter((f) => f.group === g),
  }));

  let nav: HTMLElement;
  $effect(() => {
    current; // keep the current row in view (deep links, hash edits)
    nav.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest' });
  });

  // Toolbar's tab stop is the first or last-focused link; keyboard focus
  // arriving from outside goes to the current endpoint instead.
  function onfocusin(e: FocusEvent) {
    const t = e.target as HTMLElement;
    const cur = nav.querySelector<HTMLElement>('[aria-current=page]');
    if (cur && t !== cur && !nav.contains(e.relatedTarget as Node) && t.matches(':focus-visible')) cur.focus();
  }
</script>

<nav class="side" aria-label="Endpoints" bind:this={nav} {onfocusin}>
  <Toolbar orientation="vertical" loop={false} aria-label="Endpoints">
    {#each groups as { g, items } (g)}
      <p class="group-label">{g}</p>
      {#each items as f (f.id)}
        <ToolbarLink class="row" href="#{f.id}" aria-current={f.id === current ? 'page' : undefined}>
          <span class="m" data-m={f.method}>{f.method === 'DELETE' ? 'DEL' : f.method}</span>
          <span class="nm">{f.name}</span>
        </ToolbarLink>
      {/each}
    {/each}
  </Toolbar>
</nav>
