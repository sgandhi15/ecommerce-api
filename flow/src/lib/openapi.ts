/*
 * Reading the API's Swagger (OpenAPI) document (src/data/openapi.json,
 * exported by `pnpm docs:openapi` in the API repo) at build time.
 */
import spec from '../data/openapi.json';
import { anchorFor, scenarios, type Scenario } from './scenarios';

/* A loose view of the OpenAPI 3 objects this site reads. */
export interface Schema {
  $ref?: string;
  allOf?: Schema[];
  type?: string;
  format?: string;
  title?: string;
  description?: string;
  enum?: (string | number)[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  example?: unknown;
  default?: unknown;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
}

interface Parameter {
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema?: Schema;
}

interface Operation {
  summary?: string;
  tags?: string[];
  security?: unknown[];
  parameters?: Parameter[];
  requestBody?: { content?: Record<string, { schema?: Schema }> };
}

interface Document {
  paths: Record<string, Record<string, Operation>>;
  components?: {
    schemas?: Record<string, Schema>;
    securitySchemes?: Record<string, { scheme?: string }>;
  };
}

const doc = spec as unknown as Document;
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

/** Follow $ref / allOf so callers always get a plain schema object. */
export function resolve(schema?: Schema): Schema {
  if (!schema) return {};
  if (schema.$ref) {
    const name = schema.$ref.split('/').pop()!;
    return { ...doc.components?.schemas?.[name], title: name };
  }
  if (schema.allOf) {
    const { allOf, ...own } = schema;
    return Object.assign({}, ...allOf.map(resolve), own);
  }
  return schema;
}

export function typeLabel(schema: Schema): string {
  if (schema.type === 'array') return `${typeLabel(resolve(schema.items))}[]`;
  if (schema.type === 'object') return schema.title || 'object';
  return schema.format ? `${schema.type} (${schema.format})` : (schema.type ?? '');
}

export function constraints(schema: Schema): string[] {
  const list: string[] = [];
  if (schema.enum) list.push(`one of: ${schema.enum.join(', ')}`);
  const { minLength: min, maxLength: max } = schema;
  if (min != null && max != null) list.push(`${min}–${max} characters`);
  else if (min != null) list.push(`at least ${min} characters`);
  else if (max != null) list.push(`at most ${max} characters`);
  if (schema.minimum != null) list.push(`minimum ${schema.minimum}`);
  if (schema.maximum != null) list.push(`maximum ${schema.maximum}`);
  if (schema.default !== undefined) list.push(`default: ${String(schema.default)}`);
  return list;
}

export interface FieldRow {
  name: string;
  type: string;
  required: boolean;
  description: string;
  constraints: string[];
}

/** One row per field; nested objects are flattened as parent.child. */
export function fieldRows(schema: Schema, prefix = ''): FieldRow[] {
  const required = schema.required || [];
  return Object.entries(schema.properties || {}).flatMap(([name, raw]) => {
    const field = resolve(raw);
    const row = {
      name: prefix + name,
      type: typeLabel(field),
      required: required.includes(name),
      description: field.description || '',
      constraints: constraints(field),
    };
    return field.properties ? [row, ...fieldRows(field, `${prefix}${name}.`)] : [row];
  });
}

/** An example value built from the schema's own examples and defaults. */
export function exampleOf(raw?: Schema): unknown {
  const schema = resolve(raw);
  if (schema.example !== undefined) return schema.example;
  if (schema.properties) {
    return Object.fromEntries(
      Object.entries(schema.properties)
        .filter(
          ([name, field]) =>
            (schema.required || []).includes(name) || resolve(field).example !== undefined,
        )
        .map(([name, field]) => [name, exampleOf(field)]),
    );
  }
  if (schema.default !== undefined) return schema.default;
  if (schema.enum) return schema.enum[0];
  if (schema.type === 'array') return [exampleOf(schema.items)];
  if (schema.type === 'number' || schema.type === 'integer') return 0;
  if (schema.type === 'boolean') return true;
  if (schema.format === 'email') return 'user@example.com';
  if (schema.format === 'password') return 'Password123!';
  return 'string';
}

export interface Endpoint {
  method: string;
  path: string;
  /** the card's anchor on the reference page */
  id: string;
  operation: Operation;
  guarded: boolean;
  /** this endpoint's flow, if it has one */
  flow?: Scenario;
  parameters: { parameter: Parameter; schema: Schema }[];
  body?: { schema: Schema; raw?: Schema };
}

const titleCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Every operation, grouped by its first tag, in document order. */
export function endpointGroups(): [string, Endpoint[]][] {
  const groups = new Map<string, Endpoint[]>();
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of METHODS) {
      const operation = item[method];
      if (!operation) continue;
      const group = titleCase(operation.tags?.[0] || 'Other');
      if (!groups.has(group)) groups.set(group, []);
      const upper = method.toUpperCase();
      const raw = operation.requestBody?.content?.['application/json']?.schema;
      groups.get(group)!.push({
        method: upper,
        path,
        id: anchorFor(upper, path),
        operation,
        guarded: !!operation.security?.length,
        flow: scenarios.find((s) => s.method === upper && s.path === path),
        parameters: (operation.parameters || []).map((parameter) => ({
          parameter,
          schema: resolve(parameter.schema),
        })),
        body: raw ? { schema: resolve(raw), raw } : undefined,
      });
    }
  }
  return [...groups];
}

export const usesBearerAuth = Object.values(doc.components?.securitySchemes || {}).some(
  (scheme) => scheme.scheme === 'bearer',
);
