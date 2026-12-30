import type { ReadTx, SubjectRef, WiredReadPort, WriteTx } from '@heynixie/kernel';
import type { z } from 'zod';
import type { ConsentOptions, ListKeeper } from '../policy/types.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type {
  Callers,
  NoteWriter,
  OperationArguments,
  RuleBody,
  RuledUse,
  StoredRule,
  UseNames,
  WrittenRule,
} from '../types.ts';
import type { keptAnswerSchema, madeSuggestionSchema, suggestInputSchema } from './constants.ts';

// When nixie suggests a rule. The package has no default for any of it.
export interface SuggestOptions {
  // how many alike approvals suggest a rule
  readonly approvals: number;

  // how long an answer counts
  readonly windowDays: number;

  // how long nixie stays quiet after you reject a suggestion or let it lapse
  readonly quietDays: number;
}

export interface SuggestionDeps {
  // null suggests nothing and keeps no answer
  readonly options: SuggestOptions | null;
  readonly consent: ConsentOptions;
  readonly placeLists: Readonly<Record<string, ListKeeper>>;
  readonly readZone: WiredReadPort<[], string>;
  readonly readUseNames: WiredReadPort<[], UseNames>;
  readonly readCallers: WiredReadPort<[], Callers>;
  readonly readShownUses: WiredReadPort<[uses: readonly SubjectRef[]], readonly RuledUse[]>;
  readonly readActiveRules: (tx: ReadTx<RulesScope>) => Promise<readonly StoredRule[]>;
  readonly readCeiling?: WiredReadPort<[actorID: string], string | null>;

  // noteBy is who wrote the note when that isn't whoever acts
  readonly writeRule: (
    tx: WriteTx<RulesScope>,
    body: RuleBody,
    noteBy?: NoteWriter,
  ) => Promise<WrittenRule>;
}

export type KeptAnswer = z.output<typeof keptAnswerSchema>;

export type MadeSuggestion = z.output<typeof madeSuggestionSchema>;

export type SuggestInput = z.output<typeof suggestInputSchema>;

// An answer in the window whose words are still there.
export interface CountedAnswer {
  readonly answerID: string;
  readonly choice: 'approve' | 'reject';
  readonly atMs: number;
  readonly kept: KeptAnswer;
}

// The answers to alike actions, with what the operation's arguments say now.
export interface AlikeGroup {
  readonly key: string;
  readonly taken: OperationArguments;
  readonly approvals: readonly CountedAnswer[];
  readonly rejectedCount: number;
}

export interface DecidedGroup extends AlikeGroup {
  // whether the rules in force already decide each approved action
  readonly isDecided: boolean;
}

export type SuggestionEnd = 'approved' | 'rejected' | 'expired' | 'withdrawn';

// A suggestion as the log holds it. made is null once a forget erased what it holds.
export interface StoredSuggestion {
  readonly suggestionID: string;

  // the kept answers it counts, which a forget leaves
  readonly answerIDs: readonly string[];
  readonly made: MadeSuggestion | null;
  readonly ended: { readonly how: SuggestionEnd; readonly atMs: number } | null;
}
