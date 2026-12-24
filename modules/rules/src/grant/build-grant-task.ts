import type { Operation, ReadTx, WiredReadPort, WriteTx } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { renderQuoted } from '../mandate/render-quoted.ts';
import type { TaskRuleChange, TaskRuleChanges } from '../propose/collect-task-rule-changes.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { WrittenRule } from '../types.ts';
import {
  TASK_RULE_WRITTEN_KIND,
  grantTaskInputSchema,
  grantTaskOutputSchema,
  grantTaskRefusalSchema,
} from './constants.ts';
import { renderTaskChange } from './render-task-change.ts';
import type { RuledTask } from './types.ts';

export interface GrantTaskDeps {
  // null for no such task, or one that has ended
  readonly readTask: WiredReadPort<[taskID: string], RuledTask | null>;
  readonly readChanges: (tx: ReadTx<RulesScope>, task: RuledTask) => Promise<TaskRuleChanges>;
  readonly writeChange: (tx: WriteTx<RulesScope>, change: TaskRuleChange) => Promise<WrittenRule>;
  readonly readZone: WiredReadPort<[], string>;
}

type GrantTaskInput = z.output<typeof grantTaskInputSchema>;

type GrantTaskRefusal = z.output<typeof grantTaskRefusalSchema>;

const MISSING: GrantTaskRefusal = {
  code: 'missing',
  message: 'No task that is still open has that ID, so no rule changed.',
};

const NO_CHANGES: TaskRuleChanges = { changes: [], mayStillAsk: [], refused: [] };

// One card with every rule change that lets a task run without asking. A yes writes all or none. The
// card's basis holds the version of each rule it changes, so a yes to a card that a changed rule left
// behind writes nothing.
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
      "Offers {{ owner.name }} one card with the rules that let a task run without asking at each run, and returns the IDs of the rules once they are approved. Use it when tasks_create returns rule changes. It works only for a task that runs more than once and was given its tools by name. A yes writes every rule and a no writes none. The rules cover only that task and end with it, and a rule of {{ owner.name }}'s that denies an action still denies it.",
    toolName: 'rules_grant_task',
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

      return {
        sentence: `Let the task ${renderQuoted(plan.task.name)} run without asking`,
        fields: [
          { label: 'Tools', value: plan.task.operations.join(', ') },
          ...changes.map((change, index) => ({
            label: `Change ${String(index + 1)}`,
            value: renderTaskChange(change, { task: plan.task.task, zone }, 'plain'),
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
            taskType: plan.task.task.type,
            taskID: plan.task.task.id,
            actionID: tx.action.id,
            change: change.rule === null ? 'added' : 'excepted',
            version: written.version,
          },
        });

        rules.push(written.shortID);
      }

      await tx.withdrawQuestions(toOfferSubject(input.taskID));

      return done({ rules });
    },
  };
}

interface GrantPlan {
  readonly task: RuledTask;
  readonly proposed: TaskRuleChanges;
}

const RUNS_ONCE: GrantTaskRefusal = {
  code: 'nothing_to_change',
  message:
    'That task runs only once, so there is no rule to offer. The rules decide each action it takes.',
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

  if (!plan.task.runsAgain) {
    return RUNS_ONCE;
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

// What the offers for one task share, so writing the rules of one closes the others. A feature closes
// cards by subjects of its own alone.
function toOfferSubject(taskID: string) {
  return { type: 'rules.rule', id: taskID } as const;
}
