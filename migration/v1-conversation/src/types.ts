import type { JsonObject } from '@heynixie/events';
import type { Unseen } from '@heynixie/v1-import/extension';

// One imported v1 history event, with its sealed content opened when the plan needs it: the
// content of a message, a report or a void, and null for any other kind.
export interface HistoryEvent {
  readonly eventID: string;

  // The v1 record's sequence, which other v1 records use to name it.
  readonly v1Sequence: number;
  readonly atMs: number;
  readonly actorID: string;

  // The v1 kind, without the history prefix.
  readonly v1Kind: string;

  // The v1 thread, or null for a record v1 kept on no thread.
  readonly thread: string | null;

  // How many attachments, such as an image or a recording, the record holds in imported history.
  readonly attachments: number;
  readonly content:
    | { readonly kind: 'present'; readonly payload: JsonObject | null }
    | { readonly kind: 'erased'; readonly erasedAtMs: number | null; readonly keyGone: KeyGone };
}

// Why an erased turn has no content: the owner forgot it in v1, v1 discarded its key as routine
// cleanup, or its key was lost with neither behind it.
export type KeyGone = 'forgotten' | 'discarded' | 'lost';

export interface PlannedMessage {
  // The ID of the history event that holds the v1 record.
  readonly messageID: string;
  readonly atMs: number;
  readonly actorID: string;

  // The sender a delivered message arrives from, or null for a message its actor posted.
  readonly sender: string | null;
  readonly content:
    | {
        readonly kind: 'present';
        readonly text: string;

        // the device v1 named on the message
        readonly sessionLabel?: string;

        // the zone v1 kept the device was in
        readonly zone?: string;
      }
    | { readonly kind: 'erased'; readonly erasedAtMs: number | null; readonly keyGone: KeyGone };
  readonly copiedFrom: readonly string[];
}

export interface ConversationPlan {
  readonly contextID: string | null;
  readonly sessionEventIDs: readonly string[];
  readonly messages: readonly PlannedMessage[];

  // One sentence per readable v1 message whose sealed content holds no words field. v1 always
  // wrote one, so each is damage, and the import refuses.
  readonly damaged: readonly string[];

  // Each imported message with attachments, which stay only in imported history, where no read
  // shows them. A message with no words reads blank.
  readonly unseen: readonly Unseen[];

  // How many attachments those messages hold.
  readonly unseenAttachments: number;
}
