import type { WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { isNamed } from '../policy/is-named.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { buildSuggestedRule } from './build-suggested-rule.ts';
import { canSuggestRule } from './can-suggest-rule.ts';
import { DAY_MS, SUGGESTION_MADE_KIND } from './constants.ts';
import { isAlikeSuggestion } from './is-alike-suggestion.ts';
import { pickQuietUntil } from './pick-quiet-until.ts';
import { toSuggestInput } from './to-suggest-input.ts';
import type {
  AlikeGroup,
  DecidedGroup,
  MadeSuggestion,
  StoredSuggestion,
  SuggestInput,
  SuggestOptions,
  SuggestionDeps,
} from './types.ts';

export interface SuggestingFacts {
  readonly options: SuggestOptions;
  readonly groups: readonly DecidedGroup[];
  readonly suggestions: readonly StoredSuggestion[];
}

const storedObject = z.record(z.string(), z.json());

// Writes a suggestion for each group of alike approvals that has earned one, and gives them.
export async function writeSuggestions(
  deps: Pick<SuggestionDeps, 'consent'>,
  tx: WriteTx<RulesScope>,
  facts: SuggestingFacts,
): Promise<readonly SuggestInput[]> {
  const options = facts.options;
  const written: SuggestInput[] = [];

  for (const group of facts.groups) {
    const answerIDs = group.approvals.map((answer) => answer.answerID);

    const alike = facts.suggestions.filter((one) =>
      isAlikeSuggestion(one, { key: group.key, answerIDs }),
    );

    // An approval counts toward one rule, so one you retired isn't suggested again at once.
    const usedUntilMs = Math.max(
      0,
      ...alike.flatMap((one) => (one.ended?.how === 'approved' ? [one.ended.atMs] : [])),
    );

    const approvals = group.approvals.filter((answer) => answer.atMs > usedUntilMs);

    const canSuggest = canSuggestRule({
      nowMs: tx.nowMs,
      approvals: options.approvals,
      approvedCount: approvals.length,
      rejectedCount: group.rejectedCount,
      hasOpenSuggestion: alike.some((one) => one.ended === null),
      quietUntilMs: pickQuietUntil(alike, options.quietDays * DAY_MS),
      isDecided: group.isDecided,
    });

    const made = canSuggest ? buildMade(deps, group, approvals) : null;

    if (made !== null) {
      const subject = tx.newSubject('rules.suggestion');

      await tx.append({
        kind: SUGGESTION_MADE_KIND,
        subject,
        clear: { answerIDs: approvals.map((answer) => answer.answerID) },
        references: approvals.map((answer) => ({
          role: 'copies',
          target: { type: 'rules.answer', id: answer.answerID },
        })),
        payload: storedObject.parse(made),
      });

      written.push(toSuggestInput(subject.id, made));
    }
  }

  return written;
}

function buildMade(
  deps: Pick<SuggestionDeps, 'consent'>,
  group: AlikeGroup,
  approvals: AlikeGroup['approvals'],
): MadeSuggestion | null {
  const rule = buildSuggestedRule(
    approvals.map((answer) => answer.kept),
    group.taken,
  );

  const latest = approvals.at(-1)?.kept;

  if (
    rule === null ||
    latest === undefined ||
    isNamed(deps.consent.neverStanding, latest) ||
    isNamed(deps.consent.alwaysAsk, latest)
  ) {
    return null;
  }

  return {
    alikeKey: group.key,
    body: rule.body,
    actor: latest.actor,
    anyArguments: [...rule.anyArguments],
    answers: approvals.map((answer) => ({ answerID: answer.answerID, atMs: answer.atMs })),
  };
}
