import type { InputOf, OperationName, ResultOf, TapAnswer } from '@heynixie/contract';
import type { LockClosed } from '../locked-secrets/types.ts';

// Why a press that takes a passkey tap did nothing. no-passkey: you left the page that adds one.
export type TapEnd =
  | { readonly kind: 'tap-cancelled' }
  | { readonly kind: 'no-passkey' }
  | LockClosed
  | Extract<TapAnswer, { kind: 'tap-refused' }>;

// How a press ended: what nixie answered, that no tap allowed it, or that no answer came. After no
// answer nixie may have done it, and the next press of the same input goes out under the same ID.
export type PressEnd<Name extends OperationName> =
  | ResultOf<Name>
  | TapEnd
  | { readonly kind: 'no-answer' };

export interface Press<Name extends OperationName> {
  readonly name: Name;
  readonly run: (input: InputOf<Name>) => Promise<PressEnd<Name>>;
  readonly state: 'idle' | 'sending' | 'waiting-for-tap' | 'retrying';

  // Opens the passkey sheet, when the browser refused to open it without another press. null while
  // nothing waits for that.
  readonly openSheet: (() => void) | null;
}
