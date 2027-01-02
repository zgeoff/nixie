import type { OutputOf } from '@heynixie/contract';
import type { ActionRecord } from '../../../system/activity/types.ts';
import type { TimelineAction } from '../../../system/modules/types.ts';
import type { InboxID } from '../../../system/types.ts';
import type { TranscriptRecord } from '../types.ts';

export type Turn = OutputOf<'agent.turns'>[number];

// The turns that ended after the first time and began before the second. A side left out is open.
export interface TurnWindow {
  readonly sinceMs?: number;
  readonly untilMs?: number;
}

export interface PlacedTool {
  readonly name: string;

  // null while it runs
  readonly outcome: Turn['tools'][number]['outcome'];
  readonly actionID: string | null;

  // what nixie recorded of the action it began, or null for none
  readonly record: ActionRecord | null;
  readonly change?: TimelineAction | undefined;
}

// One line of a turn. tools: tools that follow each other, with the turn's totals after its last.
// cut: the words of a reply that ended before nixie saved it. summary: one took the place of older
// messages. renewal: the assistant's context was built again. record: what the model was sent.
export type TurnEntry = {
  readonly key: string;
  readonly atMs: number;
  readonly inboxID?: InboxID;
  readonly agentLabel?: string;
} & (
  | {
      readonly kind: 'tools';
      readonly turnID: string;
      readonly tools: readonly PlacedTool[];
      readonly totals: Turn | null;
    }
  | { readonly kind: 'end'; readonly text: string }
  | { readonly kind: 'cut'; readonly text: string }
  | {
      readonly kind: 'summary';
      readonly compaction: NonNullable<Turn['compaction']>;

      // null when its words are gone or have yet to load
      readonly text: string | null;
    }
  | { readonly kind: 'renewal'; readonly reason: string }
  | { readonly kind: 'forget'; readonly record: ActionRecord }
  | { readonly kind: 'record'; readonly record: TranscriptRecord }
);
