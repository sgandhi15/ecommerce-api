<script lang="ts">
  import { Radio, RadioGroup } from '@ui-sdk/svelte/radio';
  import type { Outcome } from '../lib/types';

  let {
    outcomes,
    value,
    onselect,
  }: { outcomes: Outcome[]; value: string; onselect: (id: string) => void } = $props();
</script>

<div class="outcomes">
  <span id="whatif" class="whatif">What if…</span>
  <RadioGroup
    class="radios"
    aria-labelledby="whatif"
    bind:value={() => value, (v) => v && v !== value && onselect(v)}
  >
    {#each outcomes as o (o.id)}
      <Radio class="pill" value={o.id}>
        <i class:ok={o.status < 400}></i>{o.label}
      </Radio>
    {/each}
  </RadioGroup>
</div>
