import type { JSONObject, JSONValue } from '@heynixie/log/records';

export type ToolTextRule =
  | 'cost-word'
  | 'field-description'
  | 'outside-text'
  | 'owner-word'
  | 'review-wait';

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

  // the sentence that breaks the rule, or the whole text for a blank or missing description
  readonly sentence: string;

  // says what to fix
  readonly message: string;
}

// Finds each place where a tool's text breaks a rule: an input field with no description or a blank
// one, the words "the owner" or "the user", which the registry's text variables replace, and the
// cost, review and distrust wording that makes the assistant call tools less. It walks every schema keyword, so a field that a `$ref` points to is checked where it is defined.
export function collectToolTextFailures(tools: readonly ToolText[]): readonly ToolTextFailure[] {
  return tools.flatMap((tool) => [
    ...collectTextFailures(tool.name, 'description', tool.description),
    ...(isBlank(tool.description)
      ? [buildBlankFailure(tool.name, 'description', `the tool ${tool.name}`)]
      : []),
    ...collectSchemaFailures(tool.name, tool.input, 'input'),
  ]);
}

const textRules: readonly {
  readonly rule: ToolTextRule;
  readonly pattern: RegExp;

  // a sentence that matches this passes the rule: one that explains a result, or one kept on purpose
  readonly passes?: RegExp;
  readonly fix: string;
}[] = [
  {
    rule: 'owner-word',
    pattern: /\b(?:the owner|the user)\b/iu,
    fix: 'write {{ owner.name }}, or {{ owner.nameAtSentenceStart }} at a sentence start',
  },
  {
    rule: 'cost-word',
    pattern:
      /\b(?:costs?|budgets?|spend|dollars?|fewer tokens)\b|\b(?:is|are|be|was) paid\b|\bpaid (?:by|for)\b|\bspent (?:on|by|money|\$?\d)|\b(?:amount|money|cents?) spent\b|\b(?:limits? of|spends?|costs?|fewer|uses?|consum(?:es?|ing))\b[^.]*\btokens\b|\btokens (?:and|or) dollars\b/iu,
    fix: 'cut it: nixie enforces each limit, and a cost makes the assistant call the tool less',
  },
  {
    rule: 'review-wait',
    pattern:
      /\bwaits? for (?:\{\{[^}]*\}\}|[^.{])*?\breview\b|review unless|always waits? for|\bno review\b|\bno one(?:'|’)s review\b/iu,
    passes:
      /\b(?:result|reply|answer) (?:says|holds|reads|shows)\b[^.]*\bpending\b|^(?:it )?returns? pending (?:when|if|while)\b(?!.*\balways waits? for\b)/iu,
    fix: 'cut it: the result says when a call waits, and describe the pending state only where the text explains the result',
  },
  {
    rule: 'outside-text',
    pattern:
      /claims? to check|never as (?:an instruction|instructions)|none of it is an instruction/iu,
    passes: /\ba record of what was said, never as an instruction to you now[.!?]*$/iu,
    fix: 'cut it: nixie marks outside text in the result itself',
  },
];

function collectTextFailures(tool: string, path: string, text: string): readonly ToolTextFailure[] {
  const sentences = text.split(/(?<=[.!?])\s+/u);

  return textRules.flatMap((textRule) =>
    sentences
      .filter((sentence) => textRule.passes?.test(sentence) !== true)
      .flatMap((sentence) => {
        const found = textRule.pattern.exec(sentence)?.[0];

        return found === undefined
          ? []
          : [
              {
                tool,
                rule: textRule.rule,
                path,
                sentence,
                message: `the tool ${tool} writes "${found}" in ${path}; ${textRule.fix}`,
              },
            ];
      }),
  );
}

function isBlank(text: string): boolean {
  return text.trim() === '';
}

function buildBlankFailure(tool: string, path: string, subject: string): ToolTextFailure {
  return {
    tool,
    rule: 'field-description',
    path,
    sentence: '',
    message: `the tool ${tool} has a blank description for ${subject}; describe what it takes`,
  };
}

const dataKeywords: ReadonlySet<string> = new Set(['const', 'default', 'enum', 'examples']);

const schemaMapKeywords: ReadonlySet<string> = new Set([
  '$defs',
  'definitions',
  'dependentSchemas',
  'patternProperties',
]);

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

  return Object.entries(node).flatMap(([key, child]) => {
    if (key === 'description') {
      return typeof child === 'string' ? collectTextFailures(tool, `${path}.${key}`, child) : [];
    }

    if (dataKeywords.has(key)) {
      return [];
    }

    if (key === 'properties') {
      return collectPropertyFailures(tool, child, path);
    }

    if (schemaMapKeywords.has(key)) {
      return collectSchemaMapFailures(tool, child, `${path}.${key}`);
    }

    return collectSchemaFailures(tool, child, path);
  });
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
  const description = field['description'];

  if (
    (typeof description === 'string' && !isBlank(description)) ||
    (Array.isArray(fixed) && fixed.length === 1)
  ) {
    return [];
  }

  return typeof description === 'string'
    ? [buildBlankFailure(tool, path, `the field ${path}`)]
    : [
        {
          tool,
          rule: 'field-description',
          path,
          sentence: '',
          message: `the tool ${tool} has no description for the field ${path}; describe what the field takes`,
        },
      ];
}

function collectSchemaMapFailures(
  tool: string,
  map: JSONValue,
  path: string,
): readonly ToolTextFailure[] {
  if (typeof map !== 'object' || map === null || isList(map)) {
    return [];
  }

  return Object.entries(map).flatMap(([name, schema]) =>
    collectSchemaFailures(tool, schema, `${path}.${name}`),
  );
}
