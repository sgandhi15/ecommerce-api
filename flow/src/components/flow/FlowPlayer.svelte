<script lang="ts">
  /*
   * The stage of the flow page: the endpoint and its outcomes ("What if…"),
   * the diagram, the caption with one dot per step, and the playback
   * controls. Rendered into the page at build time, then made interactive.
   *
   * Keys: Space plays / pauses; ← → step back and forth.
   */
  import { onMount } from 'svelte';
  import Diagram from './Diagram.svelte';
  import { createPlayer, type Player, type PlayerState } from '../../lib/player';
  import type { Scenario } from '../../lib/scenarios';
  import { takeAutoplay, takeEarlyClick } from '../../lib/autoplay';

  let { scenario }: { scenario: Scenario } = $props();

  let svg = $state<SVGSVGElement>();
  let player: Player | null = null;
  let variantIndex = $state(0);
  let ready = $state(false);
  let ps = $state<PlayerState>({ index: -1, stepDone: false, busy: false, running: false });

  const variant = $derived(scenario.variants[variantIndex]);
  const steps = $derived(variant.steps);
  const last = $derived(steps.length - 1);
  const playing = $derived(ps.busy && ps.running);
  const finished = $derived(!ps.busy && ps.stepDone && ps.index === last);
  const current = $derived(ps.index >= 0 ? steps[ps.index] : null);

  /** What a screen reader hears when the caption changes. */
  const announcement = $derived(
    current
      ? `Step ${ps.index + 1} of ${steps.length}: ${current.title}. ${current.text}`
      : '',
  );

  onMount(() => {
    player = createPlayer(svg!, (next) => (ps = next));
    player.load(steps);

    // A control clicked while this was still loading, or opened from the
    // sidebar / "Watch the flow": act on it now (see lib/autoplay.ts).
    const early = takeEarlyClick();
    const autoplay = takeAutoplay();
    if (early?.action === 'variant') {
      variantIndex = early.index;
      chooseVariant();
    } else if (early?.action === 'step') {
      player.goTo(early.index);
    } else if (early?.action === 'play' || autoplay) {
      player.playPause();
    }
    ready = true;

    // Space and the arrow keys drive playback, unless a control has focus.
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as Element).closest('input, select, textarea, button, a')) return;
      if (event.key === ' ') {
        event.preventDefault();
        player?.playPause();
      } else if (event.key === 'ArrowRight') {
        player?.next();
      } else if (event.key === 'ArrowLeft') {
        player?.previous();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      player?.destroy();
    };
  });

  function chooseVariant() {
    player?.load(scenario.variants[variantIndex].steps);
    player?.playPause();
  }

  const PLAY = 'M4 2.5v11l9-5.5z';
  const PAUSE = 'M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z';
</script>

<section class="panel stage" aria-label="Flow diagram" data-ready={ready ? '' : undefined}>
  <div class="stage-head">
    <div class="endpoint">
      <span class="method" data-method={scenario.method}>{scenario.method}</span>
      <code>{scenario.path}</code>
      {#if scenario.guarded}<span class="access">JWT required</span>{/if}
    </div>
    <div class="variants" role="radiogroup" aria-labelledby="variants-label">
      <span class="variants-label" id="variants-label">What if…</span>
      {#each scenario.variants as option, i (option.id)}
        <label
          class="variant"
          data-tone={option.status >= 400 ? 'bad' : 'good'}
          data-early="variant:{i}"
        >
          <input
            type="radio"
            name="variant"
            value={i}
            bind:group={variantIndex}
            onchange={chooseVariant}
          />
          {option.label}
        </label>
      {/each}
    </div>
  </div>

  <div class="diagram-scroll">
    <Diagram bind:svg />
  </div>

  <div class="caption">
    <ol class="steps" aria-label="Steps">
      {#each steps as step, i (`${variant.id}-${i}`)}
        <li>
          <button
            class="step-dot"
            data-early="step:{i}"
            type="button"
            title={step.title}
            aria-label="Step {i + 1}: {step.title}"
            aria-current={i === ps.index ? 'step' : undefined}
            data-done={i < ps.index ? '' : undefined}
            onclick={() => player?.goTo(i)}
          >
            {i + 1}
          </button>
        </li>
      {/each}
    </ol>

    <!-- Every caption of this operation is stacked in one cell, so the box
         is as tall as the longest and the diagram never changes size. -->
    <div class="caption-stack" aria-hidden="true">
      <div data-shown={ps.index < 0 ? '' : undefined}>
        <h3 class="caption-title">{scenario.name}</h3>
        <p class="caption-text">{scenario.summary}</p>
      </div>
      {#each scenario.variants as option (option.id)}
        {#each option.steps as step, i (`${option.id}-${i}`)}
          <div data-shown={option === variant && i === ps.index ? '' : undefined}>
            <h3 class="caption-title">{step.title}</h3>
            <p class="caption-text">{step.text}</p>
          </div>
        {/each}
      {/each}
    </div>
    <p class="sr-only" aria-live="polite">{announcement}</p>
  </div>

  <div class="controls">
    <div class="player" role="toolbar" aria-label="Playback">
      <button
        type="button"
        aria-label="Restart"
        title="Restart"
        aria-disabled={ps.index < 0}
        onclick={() => player?.reset()}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2v12M13 2 6 8l7 6z" /></svg>
      </button>
      <button
        type="button"
        aria-label="Previous step"
        title="Previous step (←)"
        aria-disabled={ps.index < 0}
        onclick={() => player?.previous()}
      >
        <svg class="stroke" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M10.5 2.5 5 8l5.5 5.5" />
        </svg>
      </button>
      <button
        class="play"
        type="button"
        title="Play / pause (Space)"
        data-early="play"
        onclick={() => player?.playPause()}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d={playing ? PAUSE : PLAY} /></svg>
        <span>{playing ? 'Pause' : finished ? 'Replay' : 'Play'}</span>
      </button>
      <button
        type="button"
        aria-label="Next step"
        title="Next step (→)"
        aria-disabled={ps.index >= last}
        onclick={() => player?.next()}
      >
        <svg class="stroke" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M5.5 2.5 11 8l-5.5 5.5" />
        </svg>
      </button>
    </div>
    <ul class="legend" aria-label="Packet colours">
      <li data-kind="req">Request</li>
      <li data-kind="res">Response</li>
      <li data-kind="evt">Event</li>
      <li data-kind="db">Database</li>
      <li data-kind="err">Error</li>
    </ul>
  </div>
</section>
