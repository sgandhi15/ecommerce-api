/*
 * TEMPORARY adapter over the old scenarios.js; the content agent replaces this
 * file with trimmed, self-contained content (same `flows` export).
 */
import type { Flow } from '../lib/types';
// @ts-expect-error untyped legacy data
import { scenarios } from './scenarios.js';

export const flows: Flow[] = (scenarios as any[]).map((s) => ({
  id: s.id,
  group: s.group,
  name: s.name,
  method: s.method,
  path: s.path,
  module: s.module,
  guarded: s.guarded,
  outcomes: s.variants.map((v: any) => ({
    id: v.id,
    label: v.label,
    status: v.status,
    steps: v.steps.map((st: any) => ({
      title: st.title,
      text: st.text,
      beats: st.beats,
      ...(st.focus ? { focus: st.focus } : {}),
    })),
  })),
}));

export const DEFAULT_FLOW = 'place-order';
