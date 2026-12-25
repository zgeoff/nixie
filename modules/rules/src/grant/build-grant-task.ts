import type { Operation, ReadTx, SubjectRef, WiredReadPort, WriteTx } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { renderQuoted } from '../mandate/render-quoted.ts';
import { isSiteKind } from '../match/is-site-kind.ts';
import type { TaskRuleChange } from '../propose/collect-task-rule-changes.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { WrittenRule } from '../types.ts';
import { collectTaskFields } from './collect-task-fields.ts';
import {
  TASK_RULE_WRITTEN_KIND,
  grantTaskInputSchema,
  grantTaskOutputSchema,
  grantTaskRefusalSchema,
} from './constants.ts';
import { renderTaskChange } from './render-task-change.ts';
import { toOfferSubject } from './to-offer-subject.ts';
import { toPlaceEntry } from './to-place-entry.ts';
import type { GrantChanges, RuledTask } from './types.ts';

export interface GrantTaskDeps {
  // null for no such task, or one that has ended
  readonly readTask: WiredReadPort<[taskID: string], RuledTask | null>;
  readonly readChanges: (tx: ReadTx<RulesScope>, task: RuledTask) => Promise<GrantChanges>;
  readonly writeChange: (tx: WriteTx<RulesScope>, change: TaskRuleChange) => Promise<WrittenRule>;
  readonly readZone: WiredReadPort<[], string>;

  // Ends what is due for the task, closes its other card and tells whoever waits for the yes.
  readonly writeAgreed: (tx: WriteTx<RulesScope>, task: SubjectRef) => Promise<void>;
}

type GrantTaskInput = z.output<typeof grantTaskInputSchema>;

type GrantTaskRefusal = z.output<typeof grantTaskRefusalSchema>;

const MISSING: GrantTaskRefusal = {
  code: 'missing',
  message: 'No task that is still open has that ID, so no rule changed.',
};

const NO_CHANGES: GrantChanges = { changes: [], mayStillAsk: [], refused: [], refusedPlaces: [] };

// One card with every rule change that lets a task run without asking. A yes writes all or none. The
// card's basis holds what the yes would write, and each tool, place and setting the task has. So a yes to a card
// that a change left behind writes nothing, even where the card's words stayed the same.
export function buildGrantTask(
  deps: GrantTaskDeps,
): Operation<RulesScope, GrantTaskInput, z.output<typeof grantTaskOutputSchema>, GrantTaskRefusal> {
  const readPlan = async (tx: ReadTx<RulesScope>, input: GrantTaskInput) => {
    const task = await deps.readTask(tx.wired, input.taskID);

    if (task === null) {
      return null;
    }

    return {
      task,
      proposed: task.operations.length === 0 ? NO_CHANGES : await deps.readChanges(tx, task),
    };
  };

  return {
    description:
      'Writes the rules that let a task run without asking, all of them or none. They cover only that task and end with it, and a rule that refuses an action still refuses it.',
    input: grantTaskInputSchema,
    content: [],
    output: grantTaskOutputSchema,
    refusal: grantTaskRefusalSchema,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      const plan = await readPlan(tx, input);

      const refusal = findRefusal(plan);

      return refusal === null ? undefined : { kind: 'refused', refusal };
    },
    impact: async (input, tx) => {
      const task = await deps.readTask(tx.wired, input.taskID);

      return {
        changesData: true,
        undoable: false,
        destinations: [],
        widensAccess: true,
        ...(task === null ? {} : { uses: [task.task, toOfferSubject(input.taskID)] }),
      };
    },
    describe: async (input, tx) => {
      const plan = await readPlan(tx, input);

      if (plan === null) {
        return { sentence: 'Let a task that has ended run without asking', fields: [] };
      }

      const zone = await deps.readZone(tx.wired);

      const changes = plan.proposed.changes;
      const mayStillAsk = plan.proposed.mayStillAsk;
      const refused = plan.proposed.refused;
      const refusedPlaces = plan.proposed.refusedPlaces;

      return {
        sentence: isChange(plan.task)
          ? `Give the task ${renderQuoted(plan.task.name)} more than you agreed to`
          : `Let the task ${renderQuoted(plan.task.name)} run without asking`,
        fields: [
          ...collectTaskFields(plan.task),
          ...changes.map((change, index) => ({
            label: `Change ${String(index + 1)}`,
            value: renderTaskChange(change, { task: plan.task.task, zone }, 'plain'),
          })),
          ...(mayStillAsk.length === 0
            ? []
            : [{ label: 'May still ask', value: mayStillAsk.join(', ') }]),
          {
            label: 'Asks you first',
            value: renderAsksFirst(plan.task.places),
          },
          ...(refused.length === 0
            ? []
            : [{ label: 'Your rules still refuse', value: refused.join(', ') }]),
          ...(refusedPlaces.length === 0
            ? []
            : [{ label: 'Places your rules refuse', value: refusedPlaces.join(', ') }]),
        ],
        basis: JSON.stringify({
          operations: plan.task.operations,
          places: plan.task.places,
          settings: plan.task.settings ?? [],
          agreed: plan.task.agreed ?? null,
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

      const rules = [];

      for (const change of plan.proposed.changes) {
        const written = await deps.writeChange(tx, change);

        await tx.append({
          kind: TASK_RULE_WRITTEN_KIND,
          subject: { type: 'rules.rule', id: written.item.id },
          clear: {
            taskType: plan.task.task.type,
            taskID: plan.task.task.id,
            actionID: tx.action.id,
            change: change.rule === null ? 'added' : 'excepted',
            version: written.version,
            blocks: change.blocks,
            leavesSome: false,
          },
        });

        rules.push(written.shortID);
      }

      await deps.writeAgreed(tx, plan.task.task);

      return done({ rules });
    },
  };
}

interface GrantPlan {
  readonly task: RuledTask;
  readonly proposed: GrantChanges;
}

const STARTED_AT_ONCE: GrantTaskRefusal = {
  code: 'nothing_to_change',
  message:
    'That task started at once, so there is no rule to offer. The rules decide each action it takes.',
};

const NOTHING_NAMED: GrantTaskRefusal = {
  code: 'nothing_to_change',
  message:
    'No tool was named for that task that it can use now, so there is no rule to offer. The rules decide each action it takes.',
};

function findRefusal(plan: GrantPlan | null): GrantTaskRefusal | null {
  if (plan === null) {
    return MISSING;
  }

  // A change can need a yes with no rule to write, such as one for a higher limit.
  if (isChange(plan.task)) {
    return null;
  }

  if (!plan.task.startsLater) {
    return STARTED_AT_ONCE;
  }

  if (plan.task.operations.length === 0) {
    return NOTHING_NAMED;
  }

  return plan.proposed.changes.length > 0
    ? null
    : {
        code: 'nothing_to_change',
        message: 'The rules already let the task do all that a rule can allow ahead.',
      };
}

function isChange(task: RuledTask): boolean {
  return (task.agreed ?? null) !== null;
}

// A rule for a person says nothing of the sites that a mail passes, so the card says so.
function renderAsksFirst(places: readonly string[]): string {
  if (places.length === 0) {
    return 'Before it reaches any place outside nixie';
  }

  const words = "Before it reaches any place outside nixie that isn't listed here";

  // an allow leaves payment frames out, so one among the places opens no other site
  const isHeld = places
    .map((place) => toPlaceEntry(place).kind)
    .every((kind) => kind === 'payment-frame' || isSiteKind(kind));

  return isHeld
    ? words
    : `${words}. To reach a listed address or room, it may contact any site on the way without asking.`;
}
