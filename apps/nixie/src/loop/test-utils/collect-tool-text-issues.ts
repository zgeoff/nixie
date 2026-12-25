import type { ToolSpec } from '@heynixie/agent';
import { isRecord } from '@zgeoff/std';

const TOOL_NAME = /\b[a-z]+(?:_[a-z]+)+\b/gu;

// What is wrong with a model's tools: an input that is no plain object, a field that nothing describes, the name of a tool
// that the model lacks, a name that was never filled in, or another name for the user.
export function collectToolTextIssues(tools: readonly ToolSpec[]): readonly string[] {
  const names = new Set(tools.map((tool) => tool.name));

  return tools.flatMap((tool) => {
    const fields = isRecord(tool.inputSchema['properties']) ? tool.inputSchema['properties'] : {};
    const words = [tool.description, ...collectDescriptions(tool.inputSchema)].join('\n');

    const values = new Set(collectValues(tool.inputSchema));

    const named = [...new Set(words.match(TOOL_NAME))];

    return [
      // A model API shows no field of a tool whose input is a choice of objects.
      ...(tool.inputSchema['type'] === 'object'
        ? []
        : [`${tool.name} takes no object at its root`]),
      ...Object.entries(fields).flatMap(([name, field]) =>
        isRecord(field) && typeof field['description'] === 'string'
          ? []
          : [`${tool.name} does not describe ${name}`],
      ),
      ...named
        .filter((name) => !names.has(name) && !values.has(name))
        .map((name) => `${tool.name} names ${name}, which is no tool here`),
      ...(words.includes('{{') ? [`${tool.name} leaves a name unfilled`] : []),
      ...(/\bthe (?:owner|user)\b/iu.test(words) ? [`${tool.name} calls the user otherwise`] : []),
    ];
  });
}

function collectDescriptions(node: unknown): readonly string[] {
  if (Array.isArray(node)) {
    return node.flatMap((item: unknown) => collectDescriptions(item));
  }

  if (!isRecord(node)) {
    return [];
  }

  const own = node['description'];

  return [
    ...(typeof own === 'string' ? [own] : []),
    ...Object.values(node).flatMap((value) => collectDescriptions(value)),
  ];
}

// The values that a field takes by name, some of which read like the name of a tool.
function collectValues(node: unknown): readonly unknown[] {
  if (Array.isArray(node)) {
    return node.flatMap((item: unknown) => collectValues(item));
  }

  if (!isRecord(node)) {
    return [];
  }

  const options: readonly unknown[] = Array.isArray(node['enum']) ? node['enum'] : [];

  return [...options, ...Object.values(node).flatMap((value) => collectValues(value))];
}
