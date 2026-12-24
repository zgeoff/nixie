import type { AnsweredAsk, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { isNamed } from '../policy/is-named.ts';
import { buildOffer } from '../propose/build-offer.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { readOperationArguments } from '../tables/read-operation-arguments.ts';
import { buildSuggestedRule } from './build-suggested-rule.ts';
import { collectKeptAction } from './collect-kept-action.ts';
import { ANSWER_KEPT_KIND, SUGGEST_OPERATION, suggestInputSchema } from './constants.ts';
import { readSuggestions } from './read-suggestions.ts';
import { toAlikeKey } from './to-alike-key.ts';
import type { SuggestionDeps } from './types.ts';
import { writeSuggestionEnd } from './write-suggestion-end.ts';

const noRuleDetail = z.object({ held: z.object({ by: z.literal('no-rule') }) });

// Keeps your answer to a card that only a missing rule raised, when "allow from now on" could have
// been offered on it. A rejection withdraws the open suggestion for alike actions in the same commit,
// and the rejection of a suggestion ends that one.
export async function writeAnswer(
  deps: SuggestionDeps,
  tx: WriteTx<RulesScope>,
  answered: AnsweredAsk,
): Promise<void> {
  const asked = answered.asked;

  if (answered.answeredBy.id !== deps.consent.you || asked === null) {
    return;
  }

  if (asked.operation === SUGGEST_OPERATION) {
    // An approval ends the suggestion as its rule is written.
    if (answered.choice === 'reject') {
      const suggestionID = suggestInputSchema.parse(asked.input).suggestionID;

      await writeSuggestionEnd(tx, { suggestionID, ended: 'rejected', atMs: answered.atMs });
    }

    return;
  }

  const taken = readOperationArguments(tx.wired, asked.operation);

  if (
    deps.options === null ||
    taken === null ||
    isNamed(deps.consent.neverStanding, asked) ||
    !noRuleDetail.safeParse(answered.reason.detail).success
  ) {
    return;
  }

  const uses = await deps.readShownUses(tx.wired, asked.impact.uses ?? []);

  if (buildOffer(asked, uses, taken).kind === 'none') {
    return;
  }

  const kept = collectKeptAction(asked, uses);

  await tx.append({
    kind: ANSWER_KEPT_KIND,
    subject: tx.newSubject('rules.answer'),
    references: [{ role: 'copies', target: { type: 'kernel.action', id: answered.actionID } }],
    clear: { choice: answered.choice, answeredAtMs: answered.atMs },
    payload: kept,
  });

  const rejected = answered.choice === 'reject' ? buildSuggestedRule([kept], taken) : null;

  if (rejected === null) {
    return;
  }

  const key = toAlikeKey(rejected.body);

  const open = await readSuggestions(tx, null);

  for (const suggestion of open) {
    if (suggestion.made !== null && toAlikeKey(suggestion.made.body) === key) {
      await writeSuggestionEnd(tx, {
        suggestionID: suggestion.suggestionID,
        ended: 'withdrawn',
        atMs: answered.atMs,
      });
    }
  }
}
