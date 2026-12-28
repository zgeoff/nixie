import type { ApplyTx, Operation, ReadTx, SubjectRef, WiredReadPort } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { isSiteKind } from '../match/is-site-kind.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { UseNames } from '../types.ts';
import { collectGrantFields } from './collect-grant-fields.ts';
import {
  TASK_RULE_WRITTEN_KIND,
  grantInputSchema,
  grantOutputSchema,
  grantRefusalSchema,
} from './constants.ts';
import type { GrantOffers } from './create-grant-offers.ts';
import type { Grants } from './create-grants.ts';
import { renderGrantChange } from './render-grant-change.ts';
import { renderMayStillAsk } from './render-may-still-ask.ts';
import { toOfferSubject } from './to-offer-subject.ts';
import { toPlaceEntry } from './to-place-entry.ts';
import { toSubjectNoun } from './to-subject-noun.ts';
import type { Grant, GrantWiring, ReadGrantChanges } from './types.ts';

export interface GrantRulesDeps
  extends Pick<Grants, 'readChanges' | 'writeChange'>, Pick<GrantOffers, 'writeOffersClosed'> {
  readonly readGrant: GrantWiring['read'];
  readonly readZone: WiredReadPort<[], string>;
  readonly readUseNames: WiredReadPort<[], UseNames>;
}

type GrantRulesInput = z.output<typeof grantInputSchema>;

type GrantRulesRefusal = z.output<typeof grantRefusalSchema>;

const MISSING: GrantRulesRefusal = {
  code: 'missing',
  message:
    'Nothing that is still open and can have rules of its own has that ID, so no rule changed.',
};

const NO_CHANGES: ReadGrantChanges = {
  changes: [],
  mayStillAsk: [],
  refused: [],
  refusedPlaces: [],
};

// One card with every rule change that lets a subject's runs go without asking. A yes writes all or
// none. The card's basis holds what the yes would write, and each tool, place and setting of the grant.
// So a yes to a card that a change left behind writes nothing, even where its words stayed the same.
export function buildGrantRules(
  deps: GrantRulesDeps,
): Operation<RulesScope, GrantRulesInput, z.output<typeof grantOutputSchema>, GrantRulesRefusal> {
  const readPlan = async (tx: ReadTx<RulesScope>, input: GrantRulesInput) => {
    const current = await deps.readGrant(tx.wired, input.subject);

    if (current === null) {
      return null;
    }

    const restored = input.restored;

    const grant =
      restored === undefined
        ? current
        : {
            ...current,
            operations: current.operations.filter((operation) =>
              restored.operations.includes(tx.fingerprint(operation)),
            ),
            places: current.places.filter((place) =>
              restored.places.includes(tx.fingerprint(place)),
            ),
          };

    return {
      current,
      grant,
      proposed:
        grant.operations.length === 0
          ? NO_CHANGES
          : await deps.readChanges(tx, input.subject, grant),
    };
  };

  return {
    description:
      'Writes the rules that let work which was set up run without asking, all of them or none. They cover only that work and end with it, and a rule that denies an action still denies it.',
    input: grantInputSchema,
    content: [],
    output: grantOutputSchema,
    refusal: grantRefusalSchema,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      const plan = await readPlan(tx, input);

      const refusal = findRefusal(plan);

      return refusal === null ? undefined : { kind: 'refused', refusal };
    },
    impact: async (input, tx) => {
      const grant = await deps.readGrant(tx.wired, input.subject);

      return {
        changesData: true,
        undoable: false,
        destinations: [],
        widensAccess: true,
        ...(grant === null ? {} : { uses: [input.subject, toOfferSubject(input.subject)] }),
      };
    },
    describe: async (input, tx) => {
      const plan = await readPlan(tx, input);

      if (plan === null) {
        return { sentence: 'Let something that has ended run without asking', fields: [] };
      }

      const zone = await deps.readZone(tx.wired);
      const names = await deps.readUseNames(tx.wired);

      const reader = { subject: input.subject, zone, names };
      const grant = plan.grant;
      const changes = plan.proposed.changes;

      const listed = [
        { label: 'May still ask', value: renderMayStillAsk(plan.proposed.mayStillAsk) },
        { label: 'Your rules still deny', value: plan.proposed.refused.join(', ') },
        { label: 'Places your rules deny', value: plan.proposed.refusedPlaces.join(', ') },
      ].filter((field) => field.value.length > 0);

      return {
        sentence:
          grant.had === null
            ? `Let ${grant.name} run without asking`
            : `Let ${grant.name} do more without asking`,
        fields: [
          ...collectGrantFields(grant),
          ...changes.map((change, index) => ({
            label: `Change ${String(index + 1)}`,
            value: renderGrantChange(change, reader, 'plain'),
          })),
          { label: 'Outside this grant', value: renderOtherPlaces(grant.places) },
          ...listed,
        ],
        approveLabel: `Let the ${toSubjectNoun(input.subject.type)} run without asking`,
        basis: JSON.stringify({
          restored: input.restored,
          operations: plan.current.operations,
          places: plan.current.places,
          settings: grant.settings,
          had: grant.had,
          changes: changes.map((change) => [
            change.rule?.item.id ?? null,
            change.rule?.version ?? null,
            change.body,
          ]),
        }),
      };
    },
    apply: async (tx, input) => {
      const plan = await readPlan(tx, input);

      const refusal = findRefusal(plan);

      if (plan === null || refusal !== null) {
        return refuse(refusal ?? MISSING);
      }

      const rules = await writeChanges(deps, tx, input.subject, plan);

      await deps.writeOffersClosed(tx, input.subject);

      return done({ rules });
    },
  };
}

interface GrantPlan {
  readonly grant: Grant;
  readonly proposed: ReadGrantChanges;
}

const RUNS_ONCE: GrantRulesRefusal = {
  code: 'nothing_to_change',
  message:
    'That work runs only once, so there is no rule to offer. The rules decide each action it takes.',
};

const NOTHING_NAMED: GrantRulesRefusal = {
  code: 'nothing_to_change',
  message:
    'No tool was named for that work that it can use now, so there is no rule to offer. The rules decide each action it takes.',
};

function findRefusal(plan: GrantPlan | null): GrantRulesRefusal | null {
  if (plan === null) {
    return MISSING;
  }

  if (!plan.grant.runsAgain) {
    return RUNS_ONCE;
  }

  if (plan.grant.operations.length === 0) {
    return NOTHING_NAMED;
  }

  return plan.proposed.changes.length > 0
    ? null
    : {
        code: 'nothing_to_change',
        message: 'The rules already let that work do all that a rule can allow ahead.',
      };
}

// A rule for a person says nothing of the sites that a mail passes, so the card says so.
function renderOtherPlaces(places: readonly string[]): string {
  if (places.length === 0) {
    return 'Your other rules decide whether nixie asks before reaching a place outside nixie';
  }

  const words =
    "Your other rules decide whether nixie asks before reaching a place outside nixie that isn't listed here";

  // an allow leaves payment frames out, so one among the places opens no other site
  const isHeld = places
    .map((place) => toPlaceEntry(place).kind)
    .every((kind) => kind === 'payment-frame' || isSiteKind(kind));

  return isHeld
    ? words
    : `${words}. To reach a listed address or room, it may contact any site on the way without asking.`;
}

async function writeChanges(
  deps: Pick<GrantRulesDeps, 'writeChange'>,
  tx: ApplyTx<RulesScope, never>,
  subject: SubjectRef,
  plan: GrantPlan,
): Promise<string[]> {
  const rules = [];

  for (const change of plan.proposed.changes) {
    const written = await deps.writeChange(tx, change);

    await tx.append({
      kind: TASK_RULE_WRITTEN_KIND,
      subject: { type: 'rules.rule', id: written.item.id },
      payload: { operations: [...plan.grant.operations] },
      clear: {
        taskType: subject.type,
        taskID: subject.id,
        actionID: tx.action.id,
        change: change.rule === null ? 'added' : 'excepted',
        version: written.version,
        blocks: change.blocks,
        leavesSome: false,
      },
    });

    rules.push(written.shortID);
  }

  return rules;
}
