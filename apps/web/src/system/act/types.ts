import type { InputOf, OperationName, ResultOf } from '@heynixie/contract';

// How a press ended: what nixie answered, or that no answer came. After no answer nixie may have
// done it, and the next press of the same input goes out under the same ID.
export type PressEnd<Name extends OperationName> = ResultOf<Name> | { readonly kind: 'no-answer' };

export interface Press<Name extends OperationName> {
  readonly name: Name;
  readonly run: (input: InputOf<Name>) => Promise<PressEnd<Name>>;
  readonly state: 'idle' | 'sending' | 'retrying';
}
