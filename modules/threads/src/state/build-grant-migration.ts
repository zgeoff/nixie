import type { EventMigration, JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { THREAD_KINDS, WAIT_KINDS } from '../constants.ts';

export interface GrantMigration {
  readonly name: string;
  readonly convert: (operations: readonly string[]) => {
    readonly operations: readonly string[];
    readonly blocked: readonly string[];
  };
}

const names = z.array(z.string());
const nested = z.record(z.string(), z.json());

export function buildGrantMigration(plan: GrantMigration): EventMigration {
  const convert = (clear: JsonObject) => ({
    ...clear,
    ...(Array.isArray(clear['operations'])
      ? { operations: plan.convert(names.parse(clear['operations'])).operations }
      : {}),
    ...(Array.isArray(clear['withheld'])
      ? { withheld: plan.convert(names.parse(clear['withheld'])).blocked }
      : {}),
  });

  return {
    name: plan.name,
    kinds: [THREAD_KINDS.opened, THREAD_KINDS.runBegan, WAIT_KINDS.set],
    up: (event) => {
      const clear = event.clear;
      const followed = clear['followed'];
      const ceiling = clear['ceiling'];

      return {
        payload: event.payload,
        clear: {
          ...convert(clear),
          ...(followed === undefined ? {} : { followed: convert(nested.parse(followed)) }),
          ...(ceiling === null || ceiling === undefined
            ? {}
            : { ceiling: convert(nested.parse(ceiling)) }),
        },
      };
    },
  };
}
