import { collectValueParts, isMatchingNode, listSchemaNodes } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { TEXT_MARKS } from '../constants.ts';
import type { Replacement } from '../translate/build-replaced-value.ts';
import type { SchemaNode, ValuePath } from '../types.ts';
import { pickShownNames } from './pick-shown-names.ts';

// What a value's keys turn into: the names a model reads, or the fields' own.
export type NameDirection = 'to-shown' | 'to-own';

// The keys of a value that read by another name, each as a replacement of its name. A model's value
// fits no branch of a union until its keys have their own names, so every branch counts for it.
export function collectNameChanges(
  schema: unknown,
  value: unknown,
  direction: NameDirection,
): readonly Replacement[] {
  return collectFrom([schema], value, [], {
    direction,
    match: {
      root: schema,
      textMarks: TEXT_MARKS,
      known: { pooled: new Map(), alone: new Map() },
    },
  });
}

interface Walk {
  readonly direction: NameDirection;
  readonly match: Parameters<typeof isMatchingNode>[2];
}

interface Part {
  readonly value: unknown;
  readonly path: ValuePath;
  readonly schemas: unknown[];
}

function collectFrom(
  schemas: readonly unknown[],
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly Replacement[] {
  if (!isRecord(value) && !Array.isArray(value)) {
    return [];
  }

  const nodes = collectNodes(schemas, value, walk);

  const owns: ReadonlyMap<string, string> = isRecord(value)
    ? pickOwnNames(nodes, value, walk)
    : new Map<string, string>();

  const parts = new Map<string, Part>();

  // The schema of a part goes by the field's own name, whatever the value calls it.
  const owned = isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).map(([name, child]) => [owns.get(name) ?? name, child]),
      )
    : value;

  const names = new Map([...owns].map(([name, own]) => [own, name]));

  for (const part of nodes.flatMap((node) => collectValueParts(node, owned))) {
    const [step] = part.path;

    if (step === undefined || part.isName) {
      continue;
    }

    const key = names.get(String(step)) ?? step;
    const known = parts.get(String(step));

    if (known === undefined) {
      parts.set(String(step), { value: part.value, path: [...path, key], schemas: [part.schema] });
    } else {
      known.schemas.push(part.schema);
    }
  }

  return [
    ...pickReplacements(nodes, value, path, { owns, walk }),
    ...[...parts.values()].flatMap((part) =>
      collectFrom(part.schemas, part.value, part.path, walk),
    ),
  ];
}

// Every node that describes the value: through references, the parts of an allOf and the branches of
// a union.
function collectNodes(
  schemas: readonly unknown[],
  value: unknown,
  walk: Walk,
): readonly SchemaNode[] {
  const nodes = new Set<SchemaNode>();

  const queue = [...schemas];

  for (const schema of queue) {
    for (const node of listSchemaNodes(schema, walk.match.root)) {
      if (!isRecord(node) || nodes.has(node)) {
        continue;
      }

      nodes.add(node);

      const branches = [node['anyOf'], node['oneOf']]
        .flatMap((listed): unknown[] => (Array.isArray(listed) ? listed : []))
        .filter(
          (branch) => walk.direction === 'to-own' || isMatchingNode(branch, value, walk.match),
        );

      const pooled: readonly unknown[] = Array.isArray(node['allOf']) ? node['allOf'] : [];

      queue.push(...branches, ...pooled);
    }
  }

  return [...nodes];
}

// Each key that a model wrote for a field with another name of its own, with that name. A key that a
// field really has stays, and so does one whose field the value names too.
function pickOwnNames(
  nodes: readonly SchemaNode[],
  value: SchemaNode,
  walk: Walk,
): ReadonlyMap<string, string> {
  if (walk.direction === 'to-shown') {
    return new Map();
  }

  const real = new Set(nodes.flatMap((node) => listFields(node)));

  return new Map(
    nodes
      .flatMap((node) => [...pickShownNames(node['properties'], walk.match.root)])
      .filter(
        ([own, shown]) =>
          Object.hasOwn(value, shown) && !real.has(shown) && !Object.hasOwn(value, own),
      )
      .map(([own, shown]) => [shown, own]),
  );
}

function listFields(node: SchemaNode): readonly string[] {
  return isRecord(node['properties']) ? Object.keys(node['properties']) : [];
}

interface NameTurn {
  readonly owns: ReadonlyMap<string, string>;
  readonly walk: Walk;
}

function pickReplacements(
  nodes: readonly SchemaNode[],
  value: SchemaNode | readonly unknown[],
  path: ValuePath,
  turn: NameTurn,
): readonly Replacement[] {
  if (turn.walk.direction === 'to-own') {
    return [...turn.owns].map(([name, own]) => ({
      path: [...path, name],
      value: own,
      isName: true,
    }));
  }

  const shown = new Map(
    nodes.flatMap((node) => [...pickShownNames(node['properties'], turn.walk.match.root)]),
  );

  return [...shown]
    .filter(([own]) => Object.hasOwn(value, own))
    .map(([own, name]) => ({ path: [...path, own], value: name, isName: true }));
}
