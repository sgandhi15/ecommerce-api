/*
 * The data model of the demo. Content lives in src/data/flows.ts.
 *
 * A Flow is one API endpoint. Each Outcome (success, and the interesting ways
 * it fails) is a list of Steps; a Step has a caption and Beats: groups of
 * Packets that travel across the diagram together, one group after another.
 *
 * A packet's route is a list of diagram edge ids (see src/lib/diagram.ts):
 *   c-g              client -> AuthGuard
 *   g-p              AuthGuard -> ValidationPipe
 *   c-p              client -> ValidationPipe (public routes skip the guard)
 *   p-<module>       ValidationPipe -> module controller
 *   auth-users       AuthService -> UsersService (direct call)
 *   bus:<from>><to>  event over the in-process event bus
 *   db:<module>      module -> its MongoDB collection
 * A leading "~" travels the edge backwards.
 */

export type ModuleId = 'app' | 'auth' | 'users' | 'products' | 'carts' | 'orders';
export type PacketKind = 'req' | 'res' | 'evt' | 'db' | 'err';

export interface Packet {
  route: string[];
  label: string;
  kind: PacketKind;
}

export interface Step {
  title: string;
  text: string;
  beats: Packet[][];
  /** a node that works in this step without a packet arriving (node id) */
  focus?: string;
}

export interface Outcome {
  id: string;
  label: string;
  status: number;
  steps: Step[];
}

export interface Flow {
  id: string;
  group: string;
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  module: ModuleId;
  guarded: boolean;
  outcomes: Outcome[];
}
