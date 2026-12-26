import type { Operation } from '@heynixie/kernel';
import { done, invalid, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { checkCondition } from '../condition/check-condition.ts';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import { readWordsZone } from '../policy/read-words-zone.ts';
import { changeOutputSchema } from '../schema/constants.ts';
import { ruleBodySchema } from '../schema/rule-body-schema.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { suggestInputSchema } from './constants.ts';
import { readOpenSuggestion } from './read-open-suggestion.ts';
import { renderCovered } from './render-covered.ts';
import type { SuggestInput, SuggestionDeps } from './types.ts';
import { writeSuggestionEnd } from './write-suggestion-end.ts';

const endedSchema = z.object({ code: z.literal('ended') });

// A suggested rule on a card, whose body you can change before you approve it. Only the round acts it.
// Each step reads the suggestion too, so a forget of an approval it counts erases the action's words.
export function buildSuggestRule(
  deps: Pick<SuggestionDeps, 'readUseNames' | 'readZone' | 'writeRule'>,
): Operation<
  RulesScope,
  SuggestInput,
  z.output<typeof changeOutputSchema>,
  z.output<typeof endedSchema>
> {
  return {
    description: 'Suggests a standing rule for something you approved several times.',
    input: suggestInputSchema,
    output: changeOutputSchema,
    refusal: endedSchema,
    check: async (input, tx) => {
      const made = await readOpenSuggestion(tx, input.suggestionID);

      if (made === null) {
        return { kind: 'refused', refusal: { code: 'ended' } };
      }

      const body = input.body;

      const checked =
        body.condition === undefined
          ? null
          : checkCondition({ cel: body.condition, note: body.note });

      return checked === null || checked.ok
        ? undefined
        : invalid(['body', 'condition'], `${checked.fault}: ${checked.detail}`);
    },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      widensAccess: true,
      destinations: [],
      uses: [{ type: 'rules.suggestion', id: input.suggestionID }],
    }),
    describe: async (input, tx) => {
      const made = await readOpenSuggestion(tx, input.suggestionID);

      // The check refuses a suggestion that ended, so only a change in between draws none.
      invariant(made !== null, 'the suggestion is over');

      const zone = await readWordsZone(deps.readZone, tx.wired);
      const names = await deps.readUseNames(tx.wired);

      const body = input.body;
      const actor = made.actor;

      const shown = {
        ...body,
        ...(body.actors === undefined
          ? {}
          : { actors: body.actors.map((id) => (id === actor.id ? actor.label : id)) }),
      };

      return {
        sentence: 'Allow this from now on?',
        fields: [
          {
            label: 'Rule',
            value: renderRuleWords(shown, zone, 'plain', names),
            edit: {
              kind: 'schema',
              path: ['body'],
              schema: z.toJSONSchema(ruleBodySchema),
            },
          },
          ...(made.anyArguments.length === 0
            ? []
            : [{ label: 'With any', value: made.anyArguments.join(', ') }]),
          {
            label: 'Covers',
            value: renderCovered(input.approvals, zone),
          },
        ],
        approveLabel: 'Allow this rule',
      };
    },
    apply: async (tx, input) => {
      const made = await readOpenSuggestion(tx, input.suggestionID);

      if (made === null) {
        return refuse({ code: 'ended' });
      }

      // A suggestion comes without a note, so one that your edit of the card brought in is yours.
      const isYourNote = tx.action.edits.length > 0 && input.body.note !== made.body.note;
      const noteBy = isYourNote ? 'you' : undefined;

      const written = await deps.writeRule(tx, input.body, noteBy);

      await writeSuggestionEnd(tx, {
        suggestionID: input.suggestionID,
        ended: 'approved',
        atMs: tx.nowMs,
      });

      return done({ rule: written.shortID, version: written.version });
    },
  };
}
