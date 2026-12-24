import { isRecord } from '@zgeoff/std';
import { UNSEEN_KEYWORD } from '../constants.ts';
import { collectValueParts, pickList } from './collect-value-parts.ts';
import { listSchemaNodes } from './list-schema-nodes.ts';
import type { SchemaNode } from './types.ts';

// Whether a parser takes the value: no and yes only when every keyword that decides it was read, and
// maybe for the rest, such as a pattern or a format.
export type SchemaFit = 'no' | 'maybe' | 'yes';

type KnownFits = Map<unknown, Map<unknown, SchemaFit>>;

export interface SchemaMatch {
  // the whole schema, which each reference names a part of
  readonly root: unknown;

  // the field marks that also take text, such as a short ID the model writes for a stored value
  readonly textMarks: readonly string[];

  // The node is one of several parts of an allOf, so a key it doesn't name may belong to another.
  readonly isPooled?: boolean;

  // The fits already worked out in this walk, by the node and the value.
  readonly known?: Readonly<Record<'pooled' | 'alone', KnownFits>>;
}

// How the value fits the schema node, following references into the root. The schema false fits
// nothing.
export function getSchemaFit(schema: unknown, value: unknown, match: SchemaMatch): SchemaFit {
  const nodes = listSchemaNodes(schema, match.root);

  return pickWorst(
    nodes.map((node, index) => {
      const fit = getKnownFit(node, value, match);

      // An older draft ignores what stands beside a reference.
      return fit === 'no' && index < nodes.length - 1 ? 'maybe' : fit;
    }),
  );
}

function pickWorst(fits: readonly SchemaFit[]): SchemaFit {
  if (fits.includes('no')) {
    return 'no';
  }

  return fits.includes('maybe') ? 'maybe' : 'yes';
}

// A schema may reach one part by many ways, or reach itself, so each node is worked out once for a
// value. One that asks for its own fit gets maybe.
function getKnownFit(node: unknown, value: unknown, match: SchemaMatch): SchemaFit {
  if (!isRecord(node)) {
    return getPlainFit(node, match);
  }

  const known: NonNullable<SchemaMatch['known']> = match.known ?? {
    pooled: new Map(),
    alone: new Map(),
  };

  const byNode = match.isPooled === true ? known.pooled : known.alone;
  const fits = byNode.get(node) ?? new Map<unknown, SchemaFit>();
  const found = fits.get(value);

  if (found !== undefined) {
    return found;
  }

  byNode.set(node, fits);
  fits.set(value, 'maybe');

  const fit = getNodeFit(node, value, { ...match, known });

  fits.set(value, fit);

  return fit;
}

function getPlainFit(node: unknown, match: SchemaMatch): SchemaFit {
  if (node === false) {
    return match.isPooled === true ? 'maybe' : 'no';
  }

  return node === true ? 'yes' : 'maybe';
}

// Every keyword that is read in full here, that only describes, or that a field puts on its node.
const READ_KEYWORDS: ReadonlySet<string> = new Set(
  [
    ['$ref', 'type', 'const', 'enum', 'not', 'anyOf', 'oneOf', 'allOf'],
    ['properties', 'required', 'additionalProperties', 'propertyNames'],
    ['items', 'prefixItems', 'additionalItems', 'minItems', 'maxItems'],
    ['minimum', 'maximum'],
    ['$schema', '$defs', 'definitions', '$comment', 'title', 'description'],
    ['default', 'examples', 'deprecated', 'readOnly', 'writeOnly'],
    ['field', 'subjectType', 'subjectTypes', 'mediaTypes', 'maxBytes', 'isShown'],
  ].flat(),
);

function getNodeFit(node: SchemaNode, value: unknown, match: SchemaMatch): SchemaFit {
  if (typeof value === 'string' && match.textMarks.some((mark) => node['field'] === mark)) {
    return isOfType(node['type'], value) ? 'yes' : 'maybe';
  }

  if (node[UNSEEN_KEYWORD] === 'anything') {
    return 'maybe';
  }

  const own = pickWorst([
    isOfType(node['type'], value) && isInBounds(node, value) ? 'yes' : 'no',
    getConstantFit(node, value),
    Object.keys(node).every((keyword) => READ_KEYWORDS.has(keyword)) ? 'yes' : 'maybe',
  ]);

  if (own === 'no') {
    return 'no';
  }

  return pickWorst([
    own,
    getChoiceFit(node, value, match),
    getNotFit(node, value, match),
    ...collectValueParts(node, value).map((part) => {
      // Inside an allOf, a closed part refuses only what every other part refuses too.
      const isPooled = part.isPooled || (match.isPooled === true && part.schema === false);
      const fit = getSchemaFit(part.schema, part.value, { ...match, isPooled });

      return fit === 'no' && !part.isSure ? 'maybe' : fit;
    }),
  ]);
}

function isOfType(type: unknown, value: unknown): boolean {
  if (type === undefined) {
    return true;
  }

  const types: readonly unknown[] = Array.isArray(type) ? type : [type];

  return types.some(
    (candidate) =>
      candidate === pickJSONType(value) || (candidate === 'number' && typeof value === 'number'),
  );
}

function pickJSONType(value: unknown): string {
  if (value === null) {
    return 'null';
  }

  if (Array.isArray(value)) {
    return 'array';
  }

  if (typeof value === 'number') {
    return Number.isInteger(value) ? 'integer' : 'number';
  }

  return typeof value;
}

// The bounds of a number and of a list's length, and the keys an object must have.
function isInBounds(node: SchemaNode, value: unknown): boolean {
  if (typeof value === 'number') {
    return isBetween(value, node['minimum'], node['maximum']);
  }

  if (Array.isArray(value)) {
    return isBetween(value.length, node['minItems'], node['maxItems']);
  }

  return (
    !isRecord(value) ||
    pickList(node, 'required').every(
      (name) => typeof name === 'string' && Object.hasOwn(value, name),
    )
  );
}

function isBetween(value: number, least: unknown, most: unknown): boolean {
  return (
    (typeof least !== 'number' || value >= least) && (typeof most !== 'number' || value <= most)
  );
}

function getConstantFit(node: SchemaNode, value: unknown): SchemaFit {
  const options = [
    ...('const' in node ? [[node['const']]] : []),
    ...(Array.isArray(node['enum']) ? [pickList(node, 'enum')] : []),
  ];

  return pickWorst(
    options.map((listed) => {
      if (listed.includes(value)) {
        return 'yes';
      }

      // Two objects or lists that hold the same are not compared.
      return isObject(value) && listed.some((option) => isObject(option)) ? 'maybe' : 'no';
    }),
  );
}

function isObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function getChoiceFit(node: SchemaNode, value: unknown, match: SchemaMatch): SchemaFit {
  return pickWorst(
    ['anyOf', 'oneOf'].map((keyword) => {
      const fits = pickList(node, keyword).map((branch) => getSchemaFit(branch, value, match));
      const fitting = fits.filter((fit) => fit !== 'no');

      if (fits.length > 0 && fitting.length === 0) {
        return 'no';
      }

      // A oneOf refuses a value that two branches take.
      const isTaken = fitting.includes('yes') && (keyword === 'anyOf' || fitting.length === 1);

      return fits.length === 0 || isTaken ? 'yes' : 'maybe';
    }),
  );
}

function getNotFit(node: SchemaNode, value: unknown, match: SchemaMatch): SchemaFit {
  if (node['not'] === undefined) {
    return 'yes';
  }

  const refused = getSchemaFit(node['not'], value, { ...match, isPooled: false });

  if (refused === 'maybe') {
    return 'maybe';
  }

  return refused === 'yes' ? 'no' : 'yes';
}
