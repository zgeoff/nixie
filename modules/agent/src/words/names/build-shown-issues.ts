import { listSchemaNodes } from '@heynixie/kernel';
import type { Issue } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { collectSchemaNodes } from '../schema/collect-schema-nodes.ts';
import type { SchemaNode, ValuePath } from '../types.ts';
import { pickShownNames } from './pick-shown-names.ts';

// What was wrong with an input, with each field under the name the model reads for it, in the paths
// and in the messages.
export function buildShownIssues(schema: SchemaNode, issues: readonly Issue[]): readonly Issue[] {
  const names = new Map<string, string>();

  for (const node of collectSchemaNodes(schema)) {
    for (const [own, shown] of pickShownNames(node['properties'], schema)) {
      names.set(own, shown);
    }
  }

  return names.size === 0
    ? issues
    : issues.map((issue) => buildShown(issue, [], { schema, names }));
}

interface ShownNames {
  readonly schema: SchemaNode;
  readonly names: ReadonlyMap<string, string>;
}

function buildShown(issue: Issue, base: ValuePath, shown: ShownNames): Issue {
  const whole = [...base, ...issue.path];

  return {
    ...issue,
    path: buildShownPath(shown.schema, whole).slice(base.length),
    message: issue.message.replaceAll(/\b[A-Za-z]\w*\b/gu, (word) => shown.names.get(word) ?? word),
    ...(issue.branches === undefined
      ? {}
      : {
          branches: issue.branches.map((branch) =>
            branch.map((inner) => buildShown(inner, whole, shown)),
          ),
        }),
  };
}

function buildShownPath(schema: SchemaNode, path: ValuePath): (string | number)[] {
  let nodes = collectNodes([schema], schema);

  return path.map((step) => {
    const shown = nodes
      .map((node) => pickShownNames(node['properties'], schema).get(String(step)))
      .find((name) => name !== undefined);

    nodes = collectNodes(
      nodes.flatMap((node) => pickChildren(node, step)),
      schema,
    );

    return shown ?? step;
  });
}

function collectNodes(schemas: readonly unknown[], root: SchemaNode): readonly SchemaNode[] {
  const nodes = new Set<SchemaNode>();

  const queue = [...schemas];

  for (const schema of queue) {
    for (const node of listSchemaNodes(schema, root)) {
      if (isRecord(node) && !nodes.has(node)) {
        nodes.add(node);

        queue.push(
          ...[node['anyOf'], node['oneOf'], node['allOf']].flatMap((listed): unknown[] =>
            Array.isArray(listed) ? listed : [],
          ),
        );
      }
    }
  }

  return [...nodes];
}

function pickChildren(node: SchemaNode, step: string | number): readonly unknown[] {
  const properties = isRecord(node['properties']) ? node['properties'] : {};

  if (Object.hasOwn(properties, step)) {
    return [properties[step]];
  }

  const leading = Array.isArray(node['prefixItems']) ? node['prefixItems'] : [];

  return [leading[Number(step)], node['items'], node['additionalProperties']];
}
