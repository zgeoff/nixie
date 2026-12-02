import type { JSONObject, JSONValue } from '@heynixie/log/records';

export type ToolTextRule = 'field-description' | 'owner-word';

export interface ToolText {
  readonly name: string;
  readonly description: string;
  readonly input: JSONObject;
}

export interface ToolTextFailure {
  readonly tool: string;
  readonly rule: ToolTextRule;

  // where in the tool the text sits: `description`, or `input.<field>.<field>` for a field
  readonly path: string;

  // says what to fix
  readonly message: string;
}

// Finds each place where a tool's text breaks a rule that the model's reading of it depends on:
// an input field with no description, and the words "the owner" or "the user" in a description,
// which the text variables of the registry replace.
export function collectToolTextFailures(tools: readonly ToolText[]): readonly ToolTextFailure[] {
  return tools.flatMap((tool) => [
    ...collectOwnerWordFailures(tool.name, 'description', tool.description),
    ...collectSchemaFailures(tool.name, tool.input, 'input'),
  ]);
}

const ownerWords = /\b(?:the owner|the user)\b/iu;

function collectOwnerWordFailures(
  tool: string,
  path: string,
  text: string,
): readonly ToolTextFailure[] {
  const word = ownerWords.exec(text)?.[0];

  return word === undefined
    ? []
    : [
        {
          tool,
          rule: 'owner-word',
          path,
          message: `the tool ${tool} writes "${word}" in ${path}; write {{ owner.name }}, or {{ owner.nameAtSentenceStart }} at a sentence start`,
        },
      ];
}

const schemaListKeys = ['anyOf', 'oneOf', 'allOf'] as const;

function collectSchemaFailures(
  tool: string,
  node: JSONValue,
  path: string,
): readonly ToolTextFailure[] {
  if (isList(node)) {
    return node.flatMap((item) => collectSchemaFailures(tool, item, path));
  }

  if (typeof node !== 'object' || node === null) {
    return [];
  }

  const description = node['description'];
  const properties = node['properties'];

  return [
    ...(typeof description === 'string'
      ? collectOwnerWordFailures(tool, `${path}.description`, description)
      : []),
    ...collectPropertyFailures(tool, properties ?? null, path),
    ...['items', 'additionalProperties', ...schemaListKeys].flatMap((key) =>
      collectSchemaFailures(tool, node[key] ?? null, path),
    ),
  ];
}

function isList(node: JSONValue): node is readonly JSONValue[] {
  return Array.isArray(node);
}

function collectPropertyFailures(
  tool: string,
  properties: JSONValue,
  path: string,
): readonly ToolTextFailure[] {
  if (typeof properties !== 'object' || properties === null || isList(properties)) {
    return [];
  }

  const failures: ToolTextFailure[] = [];

  for (const [name, field] of Object.entries(properties)) {
    failures.push(
      ...collectMissingDescription(tool, field, `${path}.${name}`),
      ...collectSchemaFailures(tool, field, `${path}.${name}`),
    );
  }

  return failures;
}

function collectMissingDescription(
  tool: string,
  field: JSONValue,
  path: string,
): readonly ToolTextFailure[] {
  if (typeof field !== 'object' || field === null || isList(field)) {
    return [];
  }

  const fixed = field['enum'];
  const isFixed = Array.isArray(fixed) && fixed.length === 1;

  return typeof field['description'] === 'string' || isFixed
    ? []
    : [
        {
          tool,
          rule: 'field-description',
          path,
          message: `the tool ${tool} has no description for the field ${path}; describe what the field takes`,
        },
      ];
}
