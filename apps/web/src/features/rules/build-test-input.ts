import type { RuleInput } from './rule-form/types.ts';
import type { TestInput } from './types.ts';

export interface TestForm {
  readonly operation: string;

  // an agent ID, a caller that system takes, or you
  readonly askedBy: string;
  readonly inputText: string;
  readonly changesData: boolean;
  readonly undoable: boolean;
  readonly widensAccess: boolean;

  // one destination a line, as its kind, a space, then its ID
  readonly destinationsText: string;

  // the price in dollars, "no rate" when nixie has none, or empty when the action costs nothing
  readonly priceText: string;

  // one thing the action uses a line, as its type, a space, then its short ID
  readonly usesText: string;
}

const NO_RATE = 'no rate';

export type BuiltTestInput =
  | { readonly kind: 'ready'; readonly input: TestInput }
  | { readonly kind: 'invalid'; readonly message: string };

// The test of a draft against one sample action. A draft of a rule in force replaces that rule;
// any other draft sits beside the rules in force.
export function buildTestInput(
  body: RuleInput,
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

  const destinations = parsePairs(form.destinationsText);

  if (destinations === null) {
    return {
      kind: 'invalid',
      message: 'Write each destination as its kind, a space, then its ID.',
    };
  }

  const uses = parsePairs(form.usesText);

  if (uses === null) {
    return {
      kind: 'invalid',
      message: 'Write each thing the action uses as its type, a space, then its short ID.',
    };
  }

  const price = parsePrice(form.priceText);

  if (price.kind === 'invalid') {
    return {
      kind: 'invalid',
      message: `Write the price as a number of dollars, or ${NO_RATE}.`,
    };
  }

  return {
    kind: 'ready',
    input: {
      draft: replacedRule === null ? { body } : { rule: replacedRule, body },
      action: {
        operation: form.operation.trim(),
        askedBy: form.askedBy,
        input,
        impact: {
          changesData: form.changesData,
          undoable: form.undoable,
          widensAccess: form.widensAccess,
          destinations: destinations.map((pair) => ({ kind: pair.first, id: pair.id })),
          ...(uses.length === 0
            ? {}
            : { uses: uses.map((pair) => ({ type: pair.first, id: pair.id })) }),
          ...(price.kind === 'free' ? {} : { price: price.price }),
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

interface Pair {
  readonly first: string;
  readonly id: string;
}

// One pair a line, as a word, a space, then an ID; null when a line has no ID.
function parsePairs(text: string): readonly Pair[] | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

  const pairs = lines.map((line) => {
    const [first, ...rest] = line.split(/\s+/u);
    const id = rest.join(' ');

    return first === undefined || id === '' ? null : { first, id };
  });

  const kept = pairs.filter((pair) => pair !== null);

  return kept.length === pairs.length ? kept : null;
}

type ParsedPrice =
  | { readonly kind: 'free' }
  | { readonly kind: 'priced'; readonly price: number | null }
  | { readonly kind: 'invalid' };

function parsePrice(text: string): ParsedPrice {
  const trimmed = text.trim();

  if (trimmed === '') {
    return { kind: 'free' };
  }

  if (trimmed.toLowerCase() === NO_RATE) {
    return { kind: 'priced', price: null };
  }

  const price = Number(trimmed);

  return Number.isFinite(price) && price >= 0 ? { kind: 'priced', price } : { kind: 'invalid' };
}
