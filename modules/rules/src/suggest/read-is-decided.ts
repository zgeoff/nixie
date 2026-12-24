import type { ReadTx } from '@heynixie/kernel';
import { pickRuling } from '../match/pick-ruling.ts';
import { readConditionZone } from '../policy/read-condition-zone.ts';
import { readPlaces } from '../policy/read-places.ts';
import { toConditionInput } from '../policy/to-ruled-action.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { OperationArguments, RuledAction, StoredRule } from '../types.ts';
import type { KeptAnswer, SuggestionDeps } from './types.ts';

export interface DecidedAnswer {
  readonly kept: KeptAnswer;
  readonly taken: OperationArguments;
}

// Whether the rules in force already decide the action, so that a new allow would change nothing: one
// allows it, or an ask or a deny outranks any allow.
export async function readIsDecided(
  deps: Pick<SuggestionDeps, 'placeLists' | 'readZone'>,
  tx: ReadTx<RulesScope>,
  rules: readonly StoredRule[],
  answered: DecidedAnswer,
): Promise<boolean> {
  const kept = answered.kept;
  const taken = answered.taken;

  const action: RuledAction = {
    operation: kept.operation,
    actorID: kept.actor.id,
    effects: kept.effects.length === 0 ? [kept.operation] : kept.effects,

    // A kept answer names no task or thread, so a rule for one of them alone never fits it.
    cause: kept.causeTypes.map((type) => ({ type, id: '' })),
    impact: {
      ...kept.change,
      destinations: await readPlaces(tx.wired, kept.destinations, deps.placeLists),
      contacts:
        kept.contacts === 'any'
          ? 'any'
          : await readPlaces(tx.wired, kept.contacts, deps.placeLists),
      ...(kept.uses.length === 0 ? {} : { uses: kept.uses }),
      ...(kept.price === undefined ? {} : { price: kept.price }),
    },
    input: toJudgedInput(kept.args, taken.pins),
    contentArgs: taken.contentArgs === null ? 'all' : new Set(taken.contentArgs),
    atMs: tx.nowMs,
    zone: await readConditionZone(deps.readZone, tx.wired),
  };

  const condition = toConditionInput(action);
  const ruled = pickRuling(rules, action, () => ({ condition }));

  return ruled.credits.length > 0;
}

// Only the first words of a command are kept, so each is judged as those words with one more after
// them. A rule for those words alone, such as an exact one, then doesn't pass for a rule for the rest.
function toJudgedInput(
  args: KeptAnswer['args'],
  pins: OperationArguments['pins'],
): KeptAnswer['args'] {
  return Object.fromEntries(
    Object.entries(args).map(([name, value]) => [
      name,
      pins[name] === 'first-words' ? `${String(value)} ...` : value,
    ]),
  );
}
