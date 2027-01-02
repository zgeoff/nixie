import type { LiveWatch, WebModule } from './types.ts';

// A permission can change whether a consumer is ready. Each choice also appears on the account.
export function buildAccountWatches(modules: readonly WebModule<string>[]): LiveWatch[] {
  const accounts = modules.find((module) => module.accountRead !== undefined)?.accountRead;

  const uses = modules.flatMap((module) =>
    module.accountUse === undefined ? [] : [module.accountUse],
  );

  if (accounts === undefined || uses.length === 0) {
    return [];
  }

  const reads = uses.map((use) => use.read);

  return [
    ...accounts.events.map((eventKindPrefix) => ({ eventKindPrefix, operations: reads })),
    ...uses.map((use) => ({ eventKindPrefix: use.event, operations: [accounts.operation] })),
  ];
}
