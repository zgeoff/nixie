import type { NextWake, OwnAction, ReadTx, WorkerContext, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { RulesScope } from '../schema/rules-tables.ts';
import { readOperationArguments } from '../tables/read-operation-arguments.ts';
import type { Callers, OperationArguments } from '../types.ts';
import { collectAlikeGroups } from './collect-alike-groups.ts';
import { DAY_MS, SUGGEST_OPERATION, SUGGEST_READ_LIMIT, suggestInputSchema } from './constants.ts';
import { pickSuggestionEnd } from './pick-suggestion-end.ts';
import { readCountedAnswers } from './read-counted-answers.ts';
import { readIsDecided } from './read-is-decided.ts';
import { readSuggestions } from './read-suggestions.ts';
import { toSuggestInput } from './to-suggest-input.ts';
import type {
  AlikeGroup,
  CountedAnswer,
  DecidedGroup,
  StoredSuggestion,
  SuggestInput,
  SuggestionDeps,
} from './types.ts';
import { writeSuggestionEnd } from './write-suggestion-end.ts';
import { writeSuggestions } from './write-suggestions.ts';

// How long after a card runs out the round looks again, so the kernel has closed it by then.
const AFTER_EXPIRY_MS = 60_000;

// Ends each suggestion that is over, writes each new one, then asks for those that have no card yet,
// so a crash in between leaves the card to the next round.
export async function runSuggestRound(
  deps: SuggestionDeps,
  context: WorkerContext<RulesScope>,
): Promise<NextWake> {
  const round = await context.write((tx) => writeRound(deps, tx));

  for (const input of round.unasked) {
    await context.act(SUGGEST_OPERATION, input, { once: input.suggestionID });
  }

  const askedUntilMs = round.unasked.length === 0 ? [] : [context.atMs + getLimitMs(deps)];
  const looksAtMs = [...round.expireAtMs, ...askedUntilMs].map((atMs) => atMs + AFTER_EXPIRY_MS);
  const ahead = looksAtMs.filter((atMs) => atMs > context.atMs);

  return { nextAtMs: ahead.length === 0 ? null : Math.min(...ahead) };
}

interface Round {
  // the suggestions with no card yet
  readonly unasked: readonly SuggestInput[];

  // when each card that waits runs out
  readonly expireAtMs: readonly number[];
}

async function writeRound(deps: SuggestionDeps, tx: WriteTx<RulesScope>): Promise<Round> {
  const options = deps.options;

  const answers =
    options === null ? [] : await readCountedAnswers(tx, tx.nowMs - options.windowDays * DAY_MS);

  const alike = collectAlikeGroups(answers, readTaken(tx, answers));

  const decidedIDs = await readDecidedIDs(deps, tx, alike);

  const groups = alike.map((group): DecidedGroup =>
    Object.assign(group, {
      isDecided:
        group.approvals.length > 0 &&
        group.approvals.every((answer) => decidedIDs.has(answer.answerID)),
    }),
  );

  const longestDays = options === null ? 0 : Math.max(options.windowDays, options.quietDays);

  const suggestions = await readSuggestions(tx, tx.nowMs - longestDays * DAY_MS);

  const countedIDs = new Set(answers.map((answer) => answer.answerID));

  const callers = await deps.readCallers(tx.wired);
  const going = await writeEnds(deps, tx, suggestions, { countedIDs, decidedIDs, callers });

  const made =
    options === null
      ? []
      : await writeSuggestions(deps, tx, { options, groups, suggestions, callers });

  return { unasked: [...going.unasked, ...made], expireAtMs: going.expireAtMs };
}

// How each operation the answers are about has its arguments now. One that is gone is left out.
function readTaken(
  tx: ReadTx<RulesScope>,
  answers: readonly CountedAnswer[],
): ReadonlyMap<string, OperationArguments> {
  const operations = new Set(answers.map((answer) => answer.kept.operation));

  return new Map(
    [...operations].flatMap((operation) => {
      const its = readOperationArguments(tx.wired, operation);

      return its === null ? [] : [[operation, its] as const];
    }),
  );
}

// The approvals whose actions the rules in force already decide.
async function readDecidedIDs(
  deps: SuggestionDeps,
  tx: ReadTx<RulesScope>,
  groups: readonly AlikeGroup[],
): Promise<ReadonlySet<string>> {
  if (groups.every((group) => group.approvals.length === 0)) {
    return new Set();
  }

  const rules = await deps.readActiveRules(tx);

  const decidedIDs = new Set<string>();

  for (const group of groups) {
    for (const answer of group.approvals) {
      const answered = { kept: answer.kept, taken: group.taken };

      const isDecided = await readIsDecided(deps, tx, rules, answered);

      if (isDecided) {
        decidedIDs.add(answer.answerID);
      }
    }
  }

  return decidedIDs;
}

interface Evidence {
  // the kept answers in the window whose words are still there
  readonly countedIDs: ReadonlySet<string>;

  // those that the rules in force already decide
  readonly decidedIDs: ReadonlySet<string>;
  readonly callers: Callers;
}

// Ends each open suggestion whose card is over, whose words a forget erased, or whose approvals the
// rules now decide, and gives the others. One with no card yet also ends when an approval it counts
// is gone.
async function writeEnds(
  deps: SuggestionDeps,
  tx: WriteTx<RulesScope>,
  suggestions: readonly StoredSuggestion[],
  evidence: Evidence,
): Promise<Round> {
  const actions = await readSuggestActions(tx);

  const unasked: SuggestInput[] = [];
  const expireAtMs: number[] = [];

  for (const suggestion of suggestions.filter((one) => one.ended === null)) {
    const suggestionID = suggestion.suggestionID;
    const made = suggestion.made;
    const action = actions.get(suggestionID);
    const counted = suggestion.answerIDs.filter((answerID) => evidence.countedIDs.has(answerID));

    const isCovered =
      counted.length > 0 && counted.every((answerID) => evidence.decidedIDs.has(answerID));

    const isGone = action === undefined && counted.length < suggestion.answerIDs.length;
    const ended = action === undefined ? null : pickSuggestionEnd(action.state);
    const ranOutAtMs = (action?.askedAtMs ?? tx.nowMs) + getLimitMs(deps);

    if (ended !== null) {
      const atMs = ended === 'expired' ? Math.min(ranOutAtMs, tx.nowMs) : tx.nowMs;

      await writeSuggestionEnd(tx, { suggestionID, ended, atMs });
    } else if (made === null || isCovered || isGone) {
      await writeSuggestionEnd(tx, { suggestionID, ended: 'withdrawn', atMs: tx.nowMs });
    } else if (action === undefined) {
      unasked.push(toSuggestInput(suggestionID, made, evidence.callers));
    } else {
      expireAtMs.push(ranOutAtMs);
    }
  }

  return { unasked, expireAtMs };
}

const askedSchema = z.object({ suggestionID: suggestInputSchema.shape.suggestionID });

// What became of each suggestion that was asked, by the suggestion's ID.
async function readSuggestActions(
  tx: WriteTx<RulesScope>,
): Promise<ReadonlyMap<string, OwnAction>> {
  const actions = await tx.readOwnActions(SUGGEST_OPERATION, { limit: SUGGEST_READ_LIMIT });

  return new Map(
    actions.flatMap((action) => {
      // Only its ID is read, so a card asked with an earlier shape of rule still counts.
      const input =
        action.input.kind === 'present' ? askedSchema.safeParse(action.input.value) : undefined;

      return input?.success === true ? [[input.data.suggestionID, action] as const] : [];
    }),
  );
}

function getLimitMs(deps: SuggestionDeps): number {
  const consent = deps.consent;

  return consent.questionLimitByOperationMs?.[SUGGEST_OPERATION] ?? consent.questionLimitMs;
}
