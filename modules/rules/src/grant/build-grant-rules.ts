import type { Operation, ReadTx, SubjectRef, WiredReadPort, WriteTx } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import type { GrantChange, GrantChanges } from '../propose/collect-grant-changes.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { WrittenRule } from '../types.ts';
import {
  TASK_RULE_WRITTEN_KIND,
  grantInputSchema,
  grantOutputSchema,
  grantRefusalSchema,
} from './constants.ts';
import { renderGrantChange } from './render-grant-change.ts';
import type { Grant, GrantWiring } from './types.ts';

export interface GrantRulesDeps {
  readonly readGrant: GrantWiring['read'];
  readonly readChanges: (
    tx: ReadTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,
  ) => Promise<GrantChanges>;
  readonly writeChange: (tx: WriteTx<RulesScope>, change: GrantChange) => Promise<WrittenRule>;
  readonly readZone: WiredReadPort<[], string>;
}

type GrantRulesInput = z.output<typeof grantInputSchema>;

type GrantRulesRefusal = z.output<typeof grantRefusalSchema>;

const MISSING: GrantRulesRefusal = {
  code: 'missing',
  message:
    'Nothing that is still open and can have rules of its own has that ID, so no rule changed.',
};

const NO_CHANGES: GrantChanges = { changes: [], mayStillAsk: [], refused: [] };

// One card with every rule change that lets a subject's runs go without asking. A yes writes all or
// none. The card's basis holds the version of each rule it changes, so a yes to a card that a changed
// rule left behind writes nothing.
export function buildGrantRules(
  deps: GrantRulesDeps,
): Operation<RulesScope, GrantRulesInput, z.output<typeof grantOutputSchema>, GrantRulesRefusal> {
  const readPlan = async (tx: ReadTx<RulesScope>, input: GrantRulesInput) => {
    const grant = await deps.readGrant(tx.wired, input.subject);

    if (grant === null) {
      return null;
    }

    return {
      grant,
      proposed:
        grant.operations.length === 0
          ? NO_CHANGES
          : await deps.readChanges(tx, input.subject, grant),
    };
  };

  return {
    description:
      "Offers {{ owner.name }} one card with the rules that let work you set up run without asking at each run, and returns the IDs of the rules once they are approved. Use it when a result lists rule changes that the work it created needs. It works only for work that runs more than once and was given its tools by name. A yes writes every rule and a no writes none. The rules cover only that work and end with it, and a rule of {{ owner.name }}'s that denies an action still denies it.",
    toolName: 'rules_grant',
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

      const changes = plan.proposed.changes;
      const mayStillAsk = plan.proposed.mayStillAsk;
      const refused = plan.proposed.refused;

      return {
        sentence: `Let ${plan.grant.name} run without asking`,
        fields: [
          { label: 'Tools', value: plan.grant.operations.join(', ') },
          ...changes.map((change, index) => ({
            label: `Change ${String(index + 1)}`,
            value: renderGrantChange(change, { subject: input.subject, zone }, 'plain'),
          })),
          ...(mayStillAsk.length === 0
            ? []
            : [{ label: 'May still ask', value: mayStillAsk.join(', ') }]),
          ...(refused.length === 0
            ? []
            : [{ label: 'Your rules still deny', value: refused.join(', ') }]),
        ],
        basis: JSON.stringify(
          changes.map((change) => [change.rule?.item.id ?? null, change.rule?.version ?? null]),
        ),
      };
    },
    apply: async (tx, input) => {
      const plan = await readPlan(tx, input);

      const refusal = findRefusal(plan);

      if (plan === null || refusal !== null) {
        return refuse(refusal ?? MISSING);
      }

      const rules = [];

      for (const change of plan.proposed.changes) {
        const written = await deps.writeChange(tx, change);

        await tx.append({
          kind: TASK_RULE_WRITTEN_KIND,
          subject: { type: 'rules.rule', id: written.item.id },
          clear: {
            taskType: input.subject.type,
            taskID: input.subject.id,
            change: change.rule === null ? 'added' : 'excepted',
            version: written.version,
          },
        });

        rules.push(written.shortID);
      }

      await tx.withdrawQuestions(toOfferSubject(input.subject));

      return done({ rules });
    },
  };
}

interface GrantPlan {
  readonly grant: Grant;
  readonly proposed: GrantChanges;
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

// What the offers for one subject share, so writing the rules of one closes the others. A feature
// closes cards by subjects of its own alone, so the ID holds the other subject whole.
function toOfferSubject(subject: SubjectRef) {
  return { type: 'rules.rule', id: `${subject.type}/${subject.id}` } as const;
}
