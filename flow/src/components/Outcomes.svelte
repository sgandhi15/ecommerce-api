<script lang="ts">
  import { Radio, RadioGroup } from '@ui-sdk/svelte/radio';
  import type { Outcome } from '../lib/types';

  let {
    outcomes,
    value,
    onselect,
  }: { outcomes: Outcome[]; value: string; onselect: (id: string) => void } = $props();
</script>

<RadioGroup
  class="outcomes"
  aria-label="What if…"
  bind:value={() => value, (v) => v && v !== value && onselect(v)}
>
  {#each outcomes as o (o.id)}
    <Radio class="outcome" value={o.id}>
      <span>{o.label}</span><code class:ok={o.status < 400}>{o.status}</code>
    </Radio>
  {/each}
</RadioGroup>
