<script lang="ts">
  import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator } from '@ui-sdk/svelte/toolbar';

  let {
    step,
    count,
    playing,
    go,
    toggle,
    restart,
  }: {
    step: number;
    count: number;
    playing: boolean;
    go: (i: number) => void;
    toggle: () => void;
    restart: () => void;
  } = $props();
</script>

<Toolbar class="controls" aria-label="Playback">
  <ToolbarButton class="btn" aria-label="Restart" onclick={restart}>↺</ToolbarButton>
  <ToolbarButton class="btn" aria-label="Previous step" disabled={step === 0} onclick={() => go(step - 1)}
    >←</ToolbarButton
  >
  <ToolbarButton class="btn play" onclick={toggle}>{playing ? 'Pause' : 'Play'}</ToolbarButton>
  <ToolbarButton
    class="btn"
    aria-label="Next step"
    disabled={step >= count - 1}
    onclick={() => go(step + 1)}>→</ToolbarButton
  >
  <ToolbarSeparator class="sep" />
  <ToolbarGroup class="dots" aria-label="Steps">
    {#each { length: count }, i (i)}
      <ToolbarButton
        class="dot"
        aria-label="Step {i + 1}"
        aria-current={i === step ? 'step' : undefined}
        onclick={() => go(i)}
      />
    {/each}
  </ToolbarGroup>
</Toolbar>
