import type { ReadTx } from '@heynixie/kernel';
import { findConditionError } from '../match/find-condition-error.ts';
import { pickRuling } from '../match/pick-ruling.ts';
import { readCeilingID } from '../policy/read-ceiling-id.ts';
import { readConditionZone } from '../policy/read-condition-zone.ts';
import { readPlaces } from '../policy/read-places.ts';
import { toConditionInput } from '../policy/to-ruled-action.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { OperationArguments, RuledAction, StoredRule } from '../types.ts';
import type { KeptAnswer, SuggestionDeps } from './types.ts';

// Stands for an argument that the kept answer leaves out.
const UNKNOWN_ARGUMENT = Symbol('unknown argument');

export interface DecidedAnswer {
  readonly kept: KeptAnswer;
  readonly taken: OperationArguments;
}

// Whether the rules in force already decide the action, so that a new allow would change nothing: one
// allows it, or an ask or a deny outranks any allow. They decide it only when they do so whether or
// not the action gave the arguments that the kept answer leaves out, and whatever those held.
export async function readIsDecided(
  deps: Pick<SuggestionDeps, 'placeLists' | 'readCeiling' | 'readZone'>,
  tx: ReadTx<RulesScope>,
  rules: readonly StoredRule[],
  answered: DecidedAnswer,
): Promise<boolean> {
  const kept = answered.kept;
  const taken = answered.taken;
  const known = toJudgedInput(kept.args, taken.pins);
  const unknown = collectUnknownArguments(kept.args, taken);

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
    input: known,
    contentArgs: taken.contentArgs === null ? 'all' : new Set(taken.contentArgs),
    atMs: tx.nowMs,
    zone: await readConditionZone(deps.readZone, tx.wired),
  };

  const names = unknown === 'all' ? [] : [...unknown];
  const given = Object.fromEntries(names.map((name) => [name, UNKNOWN_ARGUMENT]));

  const readable = rules
    .filter((rule) => rule.body?.checks?.some((check) => isUnknown(check.arg, unknown)) !== true)
    .map((rule) => buildOpenedRule(rule, unknown));

  const ceilingID = await readCeilingID(deps.readCeiling, tx.wired, action.actorID);

  return [known, { ...known, ...given }].every((input) =>
    isDecided(readable, { ...action, input }, ceilingID),
  );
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

type UnknownArguments = ReadonlySet<string> | 'all';

// With no argument marked as free text, a kept answer holds none of them.
function collectUnknownArguments(
  args: KeptAnswer['args'],
  taken: OperationArguments,
): UnknownArguments {
  if (taken.contentArgs === null) {
    return 'all';
  }

  const open = Object.keys(taken.pins).filter((name) => taken.pins[name] === 'any');

  return new Set([...open, ...taken.contentArgs].filter((name) => !Object.hasOwn(args, name)));
}

function isUnknown(path: string, unknown: UnknownArguments): boolean {
  const [name = path] = path.split('.');

  return unknown === 'all' || unknown.has(name);
}

// A block with a check on an unknown argument may spare the action, so it is read without that check.
function buildOpenedRule(rule: StoredRule, unknown: UnknownArguments): StoredRule {
  if (rule.body?.except === undefined) {
    return rule;
  }

  const except = rule.body.except.map((block) =>
    block.checks === undefined
      ? block
      : { ...block, checks: block.checks.filter((check) => !isUnknown(check.arg, unknown)) },
  );

  return { ...rule, body: { ...rule.body, except } };
}

// The code of the condition library for a value of no type it knows, such as a symbol.
const UNKNOWN_ARGUMENT_CODE = 'unsupported_type';

function isDecided(
  rules: readonly StoredRule[],
  action: RuledAction,
  ceilingID: string | null,
): boolean {
  const context = { condition: toConditionInput(action) };

  const checkable = rules.filter(
    (rule) =>
      rule.body === null ||
      findConditionError(rule.body, action, context)?.code !== UNKNOWN_ARGUMENT_CODE,
  );

  return pickRuling(checkable, action, () => context, ceilingID).credits.length > 0;
}
