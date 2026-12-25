import { parseLines } from '../../system/rule-form/parse-lines.ts';
import type { RuleBody } from '../../system/rule-form/types.ts';
import type { TestInput } from './types.ts';

export interface TestForm {
  readonly operation: string;
  readonly actorID: string;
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

  // one effect a line, or empty for the operation's own name
  readonly effectsText: string;

  // one site a line, or any for every site
  readonly contactsText: string;

  // one thing the action is part of a line, as its type, a space, then its short ID
  readonly causeText: string;
}

const NO_RATE = 'no rate';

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

  const cause = parsePairs(form.causeText);

  if (cause === null) {
    return {
      kind: 'invalid',
      message: 'Write each thing the action is part of as its type, a space, then its short ID.',
    };
  }

  const effects = parseLines(form.effectsText);
  const sites = parseLines(form.contactsText);
  const isAnySite = sites.length === 1 && sites[0]?.toLowerCase() === 'any';
  const contacts = isAnySite ? 'any' : sites;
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
        actorID: form.actorID,
        input,
        ...(cause.length === 0
          ? {}
          : { cause: cause.map((pair) => ({ type: pair.first, id: pair.id })) }),
        impact: {
          changesData: form.changesData,
          undoable: form.undoable,
          widensAccess: form.widensAccess,
          destinations: destinations.map((pair) => ({ kind: pair.first, id: pair.id })),
          ...(effects.length === 0 ? {} : { effects }),
          ...(contacts.length === 0 ? {} : { contacts }),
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
  const pairs = parseLines(text).map((line) => {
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
