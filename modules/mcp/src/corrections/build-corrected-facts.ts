import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { toArgumentText } from '../tools/to-argument-text.ts';
import type { ToolCorrection } from '../types.ts';

export interface CorrectedFacts {
  readonly recipients: readonly { readonly kind: string; readonly id: string }[];
  readonly price: number | null;
}

// Whom a call reaches beside the server, and what it costs, as the user's correction reads its
// arguments. The price is null, which means unknown, unless the correction names the argument that holds
// it and that holds an amount, because a server never says what a call costs.
export function buildCorrectedFacts(
  correction: ToolCorrection | null,
  input: JsonObject,
): CorrectedFacts {
  if (correction === null) {
    return { recipients: [], price: null };
  }

  return {
    recipients: Object.entries(correction.destinations).flatMap(([name, kind]) =>
      toRecipients(input[name]).map((id) => ({ kind, id })),
    ),
    price: correction.amount === null ? null : toAmount(input[correction.amount]),
  };
}

function toRecipients(value: JsonValue | undefined): readonly string[] {
  if (value === undefined || value === null) {
    return [];
  }

  return isList(value) ? value.map((entry) => toArgumentText(entry)) : [toArgumentText(value)];
}

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function toAmount(value: JsonValue | undefined): number | null {
  return typeof value === 'number' && value >= 0 ? value : null;
}
