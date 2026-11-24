/*
 * Typed access to the scenario data in src/data/scenarios.js.
 */
import * as data from '../data/scenarios.js';

export type PacketKind = 'req' | 'res' | 'evt' | 'db' | 'err';

/** A label travelling along one or more diagram edges (see diagram.ts). */
export interface Packet {
  route: string[];
  label: string;
  kind: PacketKind;
}

export interface Step {
  title: string;
  text: string;
  /** groups of packets that travel together, one group after another */
  beats: Packet[][];
  /** a node that does work in this step without a packet arriving */
  focus?: string;
  /** this step carries the response back to the client */
  respond?: boolean;
}

export interface Variant {
  id: string;
  label: string;
  status: number;
  steps: Step[];
}

export interface Scenario {
  id: string;
  group: string;
  name: string;
  method: string;
  path: string;
  module: string;
  guarded: boolean;
  summary: string;
  variants: Variant[];
}

export const scenarios = data.scenarios as Scenario[];
export const anchorFor = data.anchorFor as (method: string, path: string) => string;
export const statusText = data.statusText as (status: number) => string;

/** The operation the flow page opens with. */
export const DEFAULT_SCENARIO = 'place-order';

/** Only what the flow player needs (not the inputs its steps were built from). */
export function forPlayer(scenario: Scenario): Scenario {
  const { id, group, name, method, path, module, guarded, summary } = scenario;
  return {
    id,
    group,
    name,
    method,
    path,
    module,
    guarded,
    summary,
    variants: scenario.variants.map(({ id, label, status, steps }) => ({
      id,
      label,
      status,
      steps: steps.map(({ title, text, beats, focus, respond }) => ({
        title,
        text,
        beats,
        ...(focus ? { focus } : {}),
        ...(respond ? { respond } : {}),
      })),
    })),
  };
}

/** Scenarios grouped by module, in data order. */
export function scenarioGroups() {
  const groups = new Map<string, Scenario[]>();
  for (const scenario of scenarios) {
    if (!groups.has(scenario.group)) groups.set(scenario.group, []);
    groups.get(scenario.group)!.push(scenario);
  }
  return [...groups];
}
