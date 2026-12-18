import type { AnyOperation } from '../types.ts';

// Operations that come and go while nixie runs, such as the tools of a server the user connected. The
// feature keeps them in memory, from its own events, so the kernel can ask inside any transaction.
export interface OperationSource {
  // The names that exist now, in the order a model reads them. A name starts with a word that no
  // feature or service has.
  readonly list: () => readonly string[];

  // The operation under a name, also one that has gone while work of it may still be open: its card
  // and its send need it. null once nobody can need it.
  readonly find: (name: string) => AnyOperation | null;
}

// One row of the capabilities table stands for all of them. Nothing can act under the row itself.
export interface ChangingOperations extends OperationSource {
  readonly kind: 'changing';
}

export function isChanging(
  declared: AnyOperation | ChangingOperations,
): declared is ChangingOperations {
  return 'kind' in declared && declared.kind === 'changing';
}
