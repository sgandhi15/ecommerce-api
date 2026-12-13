<script lang="ts">
  /*
   * The player: one button (Play / Pause, and Replay once the last step is
   * reached) and a track with one segment per step. A segment jumps to its
   * step; the current one fills up as its packets travel. Arrow keys move
   * between segments (the toolbar's roving focus); the page's own arrow and
   * Space shortcuts live in App.svelte.
   */
  import { Toolbar, ToolbarButton } from '@ui-sdk/svelte/toolbar';

  let {
    step,
    count,
    playing,
    progress,
    go,
    toggle,
  }: {
    step: number;
    count: number;
    playing: boolean;
    progress: number;
    go: (i: number) => void;
    toggle: () => void;
  } = $props();

  const mode = $derived(playing ? 'Pause' : step >= count - 1 ? 'Replay' : 'Play');

  // On the track, arrows step (the toolbar moves focus along with them).
  function onkeydown(e: KeyboardEvent) {
    const to = { ArrowRight: step + 1, ArrowLeft: step - 1, Home: 0, End: count - 1 }[e.key];
    if (to !== undefined) go(to);
  }
</script>

<div class="player">
  <button type="button" class="play" data-mode={mode.toLowerCase()} onclick={toggle}>
    <svg viewBox="0 0 14 14" aria-hidden="true">
      {#if mode === 'Pause'}
        <rect x="2" y="1" width="3.5" height="12" rx="1" /><rect x="8.5" y="1" width="3.5" height="12" rx="1" />
      {:else if mode === 'Play'}
        <path d="M3 1.5v11l9.5-5.5z" />
      {:else}
        <path d="M7 2a5 5 0 1 1-4.6 3H.8l2.6-3 2.6 3H3.9A3.6 3.6 0 1 0 7 3.4z" />
      {/if}
    </svg>
    {mode}
  </button>
  <div class="where">
    <p class="count" aria-hidden="true">Step <b>{step + 1}</b> of {count}</p>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div {onkeydown}>
      <Toolbar class="track" aria-label="Steps" loop={false}>
        {#each { length: count }, i (i)}
          <ToolbarButton
            class="seg"
            aria-label="Step {i + 1}"
            aria-current={i === step ? 'step' : undefined}
            data-state={i < step ? 'done' : i === step ? 'current' : 'todo'}
            style={i === step ? `--p: ${Math.round(progress * 100)}%` : undefined}
            onclick={() => go(i)}
          />
        {/each}
      </Toolbar>
    </div>
  </div>
</div>
