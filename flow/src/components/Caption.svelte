<script lang="ts">
  import type { Outcome } from '../lib/types';
  import { nn, statusText } from '../lib/http';

  // Swipe left / right on the caption to step (phones). Vertical scrolling
  // still works: only a mostly-horizontal drag of 40px or more counts.
  let { outcome, step, go }: { outcome: Outcome; step: number; go: (i: number) => void } = $props();

  const s = $derived(outcome.steps[step] ?? outcome.steps[0]);
  const last = $derived(step === outcome.steps.length - 1);

  let x0 = 0, y0 = 0, id = -1;
  function down(e: PointerEvent) {
    if (e.pointerType === 'mouse') return;
    (x0 = e.clientX), (y0 = e.clientY), (id = e.pointerId);
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== id) return;
    id = -1;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) go(step + (dx < 0 ? 1 : -1));
  }
</script>

<div class="caption" aria-live="polite" onpointerdown={down} onpointerup={up} onpointercancel={() => (id = -1)}>
  <p class="callout">
    <span>Step {nn(step + 1)}</span>
    {#if last}
      <b class="status" class:ok={outcome.status < 400}>{statusText(outcome.status)}</b>
    {/if}
  </p>
  <h3>{s.title}</h3>
  <p class="text">{s.text}</p>
</div>
