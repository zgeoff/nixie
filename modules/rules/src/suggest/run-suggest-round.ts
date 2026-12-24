import type { NextWake, OwnAction, WorkerContext, WriteTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import { readOperationArguments } from '../tables/read-operation-arguments.ts';
import type { StoredRule } from '../types.ts';
import { collectAlikeGroups } from './collect-alike-groups.ts';
import { DAY_MS, SUGGEST_OPERATION, SUGGEST_READ_LIMIT, suggestInputSchema } from './constants.ts';
import { pickSuggestionEnd } from './pick-suggestion-end.ts';
import { readCountedAnswers } from './read-counted-answers.ts';
import { readIsDecided } from './read-is-decided.ts';
import { readSuggestions } from './read-suggestions.ts';
import { toAlikeKey } from './to-alike-key.ts';
import { toSuggestInput } from './to-suggest-input.ts';
import type {
  AlikeGroup,
  DecidedGroup,
  MadeSuggestion,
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

  const rules = await deps.readActiveRules(tx);

  const answers =
    options === null ? [] : await readCountedAnswers(tx, tx.nowMs - options.windowDays * DAY_MS);

  const taken = new Map(
    [...new Set(answers.map((answer) => answer.kept.operation))].flatMap((operation) => {
      const its = readOperationArguments(tx.wired, operation);

      return its === null ? [] : [[operation, its] as const];
    }),
  );

  const groups: DecidedGroup[] = [];

  for (const group of collectAlikeGroups(answers, taken)) {
    const isDecided = await readIsGroupDecided(deps, tx, rules, group);

    groups.push({ ...group, isDecided });
  }

  const longestDays = options === null ? 0 : Math.max(options.windowDays, options.quietDays);

  const suggestions = await readSuggestions(tx, tx.nowMs - longestDays * DAY_MS);
  const going = await writeEnds(deps, tx, suggestions, groups);

  const made =
    options === null ? [] : await writeSuggestions(deps, tx, { options, groups, suggestions });

  return { unasked: [...going.unasked, ...made], expireAtMs: going.expireAtMs };
}

async function readIsGroupDecided(
  deps: SuggestionDeps,
  tx: WriteTx<RulesScope>,
  rules: readonly StoredRule[],
  group: AlikeGroup,
): Promise<boolean> {
  const decided = await Promise.all(
    group.approvals.map((answer) =>
      readIsDecided(deps, tx, rules, { kept: answer.kept, taken: group.taken }),
    ),
  );

  return decided.length > 0 && decided.every(Boolean);
}

// Ends each open suggestion whose card is over, whose words a forget erased, or which a rule now
// covers, and gives the others.
async function writeEnds(
  deps: SuggestionDeps,
  tx: WriteTx<RulesScope>,
  suggestions: readonly StoredSuggestion[],
  groups: readonly DecidedGroup[],
): Promise<Round> {
  const actions = await readSuggestActions(tx);

  const unasked: SuggestInput[] = [];
  const expireAtMs: number[] = [];

  for (const suggestion of suggestions.filter((one) => one.ended === null)) {
    const suggestionID = suggestion.suggestionID;
    const made = suggestion.made;
    const action = actions.get(suggestionID);
    const ended = action === undefined ? null : pickSuggestionEnd(action.state);
    const ranOutAtMs = (action?.askedAtMs ?? tx.nowMs) + getLimitMs(deps);

    if (ended !== null) {
      const atMs = ended === 'expired' ? Math.min(ranOutAtMs, tx.nowMs) : tx.nowMs;

      await writeSuggestionEnd(tx, { suggestionID, ended, atMs });
    } else if (made === null || isCovered(made, groups)) {
      await writeSuggestionEnd(tx, { suggestionID, ended: 'withdrawn', atMs: tx.nowMs });
    } else if (action === undefined) {
      unasked.push(toSuggestInput(suggestionID, made));
    } else {
      expireAtMs.push(ranOutAtMs);
    }
  }

  return { unasked, expireAtMs };
}

// What became of each suggestion that was asked, by the suggestion's ID.
async function readSuggestActions(
  tx: WriteTx<RulesScope>,
): Promise<ReadonlyMap<string, OwnAction>> {
  const actions = await tx.readOwnActions(SUGGEST_OPERATION, { limit: SUGGEST_READ_LIMIT });

  return new Map(
    actions.flatMap((action) => {
      const input =
        action.input.kind === 'present'
          ? suggestInputSchema.safeParse(action.input.value)
          : undefined;

      return input?.success === true ? [[input.data.suggestionID, action] as const] : [];
    }),
  );
}

function getLimitMs(deps: SuggestionDeps): number {
  const consent = deps.consent;

  return consent.questionLimitByOperationMs?.[SUGGEST_OPERATION] ?? consent.questionLimitMs;
}

function isCovered(made: MadeSuggestion, groups: readonly DecidedGroup[]): boolean {
  const key = toAlikeKey(made.body);

  return groups.some((group) => group.key === key && group.isDecided);
}
