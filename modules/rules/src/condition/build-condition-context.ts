import { isRecord } from '@zgeoff/std';
import { buildGuardedArgs } from './build-guarded-args.ts';
import {
  maxInputDepth,
  maxInputListElements,
  maxInputStringUnits,
  maxInputValues,
} from './constants.ts';
import type { ConditionInput } from './types.ts';

export type ConditionContext =
  | { readonly status: 'ok'; readonly context: Record<string, unknown> }
  | { readonly status: 'too_large' };

class InputTooLargeError extends Error {
  override readonly name = 'InputTooLargeError';
}

interface Budget {
  stringUnits: number;
  values: number;
}

// What a condition reads, built from the action and nothing else. Reading a content argument that was
// given fails, as does asking whether it is there or how many there are. An integral number becomes an
// int and any other a double, and every string is in NFC.
export function buildConditionContext(call: ConditionInput): ConditionContext {
  const budget: Budget = { stringUnits: 0, values: 0 };

  try {
    const content = call.contentArgs;
    const given = isRecord(call.args) ? Object.entries(call.args) : [];
    const entries = content === 'all' ? [] : given.filter(([name]) => !content.has(name));

    const hidden = given
      .filter(([name, value]) => value !== undefined && (content === 'all' || content.has(name)))
      .map(([name]) => name.normalize('NFC'));

    if (entries.length > maxInputListElements) {
      throw new InputTooLargeError();
    }

    const args = Object.fromEntries(
      entries.map(([name, value]) => [convertText(name, budget), convertValue(value, budget, 1)]),
    );

    return {
      status: 'ok',
      context: {
        operation: convertText(call.operation, budget),
        effects: convertList(call.effects, budget),
        cause: convertList(call.cause, budget),
        actor: convertText(call.actor, budget),
        args: hidden.length === 0 ? args : buildGuardedArgs(args, new Set(hidden)),
        destinations: convertList(call.destinations, budget),
        now: new Date(call.atMs),
      },
    };
  } catch (error) {
    if (error instanceof InputTooLargeError) {
      return { status: 'too_large' };
    }

    throw error;
  }
}

function convertText(text: string, budget: Budget): string {
  budget.stringUnits += text.length;

  if (budget.stringUnits > maxInputStringUnits) {
    throw new InputTooLargeError();
  }

  return text.normalize('NFC');
}

const int64Limit = 2 ** 63;

function convertValue(value: unknown, budget: Budget, depth: number): unknown {
  budget.values += 1;

  if (depth > maxInputDepth || budget.values > maxInputValues) {
    throw new InputTooLargeError();
  }

  if (typeof value === 'string') {
    return convertText(value, budget);
  }

  if (typeof value === 'number') {
    return Number.isInteger(value) && Math.abs(value) < int64Limit ? BigInt(value) : value;
  }

  if (Array.isArray(value)) {
    if (value.length > maxInputListElements) {
      throw new InputTooLargeError();
    }

    return value.map((item: unknown) => convertValue(item, budget, depth + 1));
  }

  if (typeof value === 'object' && value !== null) {
    if (Object.keys(value).length > maxInputListElements) {
      throw new InputTooLargeError();
    }

    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        convertText(key, budget),
        convertValue(item, budget, depth + 1),
      ]),
    );
  }

  return value;
}

function convertList(items: readonly string[], budget: Budget): string[] {
  if (items.length > maxInputListElements) {
    throw new InputTooLargeError();
  }

  return items.map((item) => convertText(item, budget));
}
