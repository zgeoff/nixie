import type { OutputOf } from '@heynixie/contract';

export type MomentRead = OutputOf<'moments.read'>;

export type MomentEntry = MomentRead['entries'][number];

export type MomentToolUse = Extract<MomentEntry, { actionID: string | null }>;

export type MomentMessage = Exclude<MomentEntry, MomentToolUse>;

export type MomentSummary = OutputOf<'moments.find'>['moments'][number];

export interface MomentsSearch {
  readonly query?: string;
  readonly retired?: boolean;
}

// What a part of the moment's page needs to change it.
export interface MomentPartProps {
  readonly moment: MomentRead;
}
