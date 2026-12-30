import type { OutputOf } from '@heynixie/contract';

export type MomentRead = OutputOf<'moments.read'>;

export type MomentEntry = MomentRead['entries'][number];

export type MomentToolUse = Extract<MomentEntry, { actionID: string | null }>;

export type MomentMessage = Exclude<MomentEntry, MomentToolUse>;

export type MomentSummary = OutputOf<'moments.find'>['moments'][number];

export interface MomentsSearch {
  readonly query?: string;
  readonly retired?: boolean;

  // one agent's moments, by its ID, or system
  readonly whose?: string;
}

// The feature whose items a moment can link to.
export interface LinkedMemory {
  // the web module that shows them, which a session that may not read them lacks
  readonly module: string;
  readonly type: string;

  // the page that opens an item that its address names
  readonly to: string;
}

// What a part of the moment's page needs to change it.
export interface MomentPartProps {
  readonly moment: MomentRead;
}
