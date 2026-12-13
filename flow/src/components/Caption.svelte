<script lang="ts">
  import type { Outcome } from '../lib/types';

  let { outcome, step }: { outcome: Outcome; step: number } = $props();

  const reasons: Record<number, string> = {
    200: 'OK',
    201: 'Created',
    204: 'No Content',
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    409: 'Conflict',
    422: 'Unprocessable Entity',
    500: 'Internal Server Error',
  };

  const s = $derived(outcome.steps[step] ?? outcome.steps[0]);
  const count = $derived(outcome.steps.length);
</script>

<div class="caption" aria-live="polite">
  <p class="count">
    Step {step + 1} of {count}
    {#if step === count - 1}
      <b class="status" class:ok={outcome.status < 400}>{outcome.status} {reasons[outcome.status] ?? ''}</b>
    {/if}
  </p>
  <h3>{s.title}</h3>
  <p class="text">{s.text}</p>
</div>
