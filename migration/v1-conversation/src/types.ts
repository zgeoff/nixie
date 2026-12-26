import type { PastedSpans } from '@heynixie/conversation/import';
import type { JsonObject } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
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

  // Who wrote it: the user, the assistant on its own thread, or one of the tasks.
  readonly from: 'user' | 'assistant' | 'task';
  readonly content:
    | {
        readonly kind: 'present';
        readonly text: string;
        readonly pasted: PastedSpans;
        readonly files: readonly PlannedFile[];
      }
    | { readonly kind: 'erased'; readonly erasedAtMs: number | null; readonly keyGone: KeyGone };
  readonly copiedFrom: readonly string[];
}

// A picture or a recording that a v1 message brought.
export interface PlannedFile {
  // Its place among the attachments of the message's history event.
  readonly position: number;
  readonly name: string;
  readonly mediaType: string;

  // How long a recording plays, or null for a picture or a length v1 did not keep.
  readonly durationMs: number | null;
}

// What saves the files of one message: their IDs in the message's order, and the events.
export interface MessageFiles {
  readonly fileIDs: readonly string[];
  readonly records: readonly ImportRecord[];
}

// What a staged file says it copies: the messages it came with, and its v1 history events.
export interface FileLinks {
  readonly messageIDs: readonly string[];
  readonly copiedFrom: readonly string[];
}

// What the staged store holds for one file that a message names.
export interface StagedFile extends FileLinks {
  readonly name: string;
  readonly mediaType: string;
  readonly threadIDs: readonly string[];

  // Whether its bytes are those of the history attachment it was copied from.
  readonly holdsHistoryBytes: boolean;
}

export interface ConversationPlan {
  // The thread the messages go to, or null when v1 held none.
  readonly threadID: string | null;
  readonly sessionEventIDs: readonly string[];
  readonly messages: readonly PlannedMessage[];

  // One sentence per readable v1 message whose sealed content holds no words field. v1 always
  // wrote one, so each is damage, and the import refuses.
  readonly damaged: readonly string[];

  // Each imported message with an attachment that is no file of its, because v1 recorded no known
  // type for it. Such an attachment stays only in imported history, where no read shows it.
  readonly unseen: readonly Unseen[];

  // How many such attachments those messages hold.
  readonly unseenAttachments: number;
}
