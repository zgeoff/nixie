import type { RuleBody, TestInput } from './types.ts';

export interface TestForm {
  readonly operation: string;
  readonly actorID: string;
  readonly inputText: string;
  readonly changesData: boolean;
  readonly undoable: boolean;
  readonly widensAccess: boolean;

  // one destination a line, as its kind, a space, then its ID
  readonly destinationsText: string;
}

export type BuiltTestInput =
  | { readonly kind: 'ready'; readonly input: TestInput }
  | { readonly kind: 'invalid'; readonly message: string };

// The test of a draft against one sample action. A draft of a rule in force replaces that rule;
// any other draft sits beside the rules in force.
export function buildTestInput(
  body: RuleBody,
  replacedRule: string | null,
  form: TestForm,
): BuiltTestInput {
  if (form.operation.trim() === '') {
    return { kind: 'invalid', message: 'Name the operation the action runs.' };
  }

  const input = parseActionInput(form.inputText);

  if (input === null) {
    return { kind: 'invalid', message: "The action's input must be a JSON object." };
  }

  const destinations = parseDestinations(form.destinationsText);

  if (destinations === null) {
    return {
      kind: 'invalid',
      message: 'Write each destination as its kind, a space, then its ID.',
    };
  }

  return {
    kind: 'ready',
    input: {
      draft: replacedRule === null ? { body } : { rule: replacedRule, body },
      action: {
        operation: form.operation.trim(),
        actorID: form.actorID,
        input,
        impact: {
          changesData: form.changesData,
          undoable: form.undoable,
          widensAccess: form.widensAccess,
          destinations,
        },
      },
    },
  };
}

function parseActionInput(text: string): Readonly<Record<string, unknown>> | null {
  if (text.trim() === '') {
    return {};
  }

  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  return Object.fromEntries(Object.entries(value));
}

function parseDestinations(text: string): { readonly kind: string; readonly id: string }[] | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

  const destinations = lines.map((line) => {
    const [kind, ...rest] = line.split(/\s+/u);
    const id = rest.join(' ');

    return kind === undefined || id === '' ? null : { kind, id };
  });

  const kept = destinations.filter((destination) => destination !== null);

  return kept.length === destinations.length ? kept : null;
}
