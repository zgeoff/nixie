import type { JSONObject, WriteTransaction } from '@heynixie/log/records';
import type { SkillSighting } from '../skill-gate/types';
import type { ResultSources, ToolImage } from '../types';

export type SettledOutcome =
  | 'result'
  | 'invalid'
  | 'denied'
  | 'error'
  | 'queued'
  | 'failed'
  | 'unknown';

export interface Settled {
  readonly outcome: SettledOutcome;
  readonly actionID: string | null;
  readonly sources: ResultSources;
  readonly content: JSONObject;
  readonly reply:
    | {
        readonly kind: 'typed';
        readonly result: JSONObject;
        readonly images: readonly ToolImage[];
        readonly isError?: true;
      }
    | {
        readonly kind: 'text';
        readonly text: string;
        readonly isError: boolean;

        // the text came from outside nixie, so the reply fences it
        readonly isOutside?: true;
      };

  // the model's loop ends its turn after this result
  readonly endsTurn?: true;

  // the code of the tool's refusal, for a result that changed nothing
  readonly refusalCode?: string;

  // sealed under the result record's key, in order
  readonly attachments?: readonly Uint8Array<ArrayBuffer>[];

  // runs in the transaction that writes the result record
  readonly writeBeside?: (tx: WriteTransaction, resultSequence: number) => Promise<void>;

  // the skill whose whole body the result returns
  readonly skillSighting?: SkillSighting;

  // runs in the transaction of every attempt to write the result record, the one that replaces a
  // refused result too, because the call has run and billed whatever the record holds
  readonly writeCharge?: (tx: WriteTransaction) => Promise<void>;
}
