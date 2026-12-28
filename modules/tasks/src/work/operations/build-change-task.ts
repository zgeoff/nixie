import { done, field, refuse } from '@heynixie/kernel';
import type { DescriptionField, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { OWN_NOTES_EFFECT } from '../constants.ts';
import { SETTING_LABELS } from '../definition/constants.ts';
import { formatSetting } from '../definition/format-setting.ts';
import { offeredRules } from '../grant/to-offered-rules.ts';
import { writeChange } from '../grant/write-change.ts';
import { changeTaskInput } from '../inputs/change-task-input.ts';
import type { ChangeTaskInput } from '../inputs/change-task-input.ts';
import type { DefinitionWords } from '../state/parse-definition-words.ts';
import { readWhenText } from '../triggers/read-when-text.ts';
import type { TaskParts } from '../types.ts';
import { changeRefusal, describeChangeRefusal } from './change-refusal.ts';
import { readChangePlan } from './read-change-plan.ts';
import type { PlannedChange } from './read-change-plan.ts';

const changeTaskOutput = z.object({
  kind: z.literal('changed'),
  firstAtMs: field.time().nullable(),
  rules: offeredRules.nullable(),
});

const DESCRIPTION = [
  'Changes a task that has not ended, and keeps its ID, its thread and all that you leave out.',
  'Use it to give a task a new brief, another time or trigger, other tools, or another way to report.',
  '{{ owner.name }} gets a notice with Undo for changes to scheduled tasks. An ongoing task gets a new brief as a message and works by it from then on. A task that starts fresh each time works by it from its next start.',
  "When the result lists rule changes, nixie shows {{ owner.name }} one card for all of them, so don't ask for them yourself. The task goes on meanwhile.",
  'To give a task one more piece of work, use tasks_message.',
].join(' ');

export function buildChangeTask(
  parts: TaskParts,
): Operation<
  TasksScope,
  ChangeTaskInput,
  z.infer<typeof changeTaskOutput>,
  z.infer<typeof changeRefusal>
> {
  return {
    description: DESCRIPTION,
    toolName: 'tasks_change',
    input: changeTaskInput,
    content: ['brief'],
    output: changeTaskOutput,
    refusal: changeRefusal,
    describeRefusal: describeChangeRefusal,
    effects: ['tasks.change', OWN_NOTES_EFFECT],
    check: async (input, tx) => {
      const plan = await readChangePlan(tx, parts, input, { ...tx.action, askedAtMs: tx.nowMs });

      return plan.kind === 'change' ? undefined : plan;
    },
    impact: async (input, tx) => {
      const plan = await readChangePlan(tx, parts, input, { ...tx.action, askedAtMs: tx.nowMs });

      return {
        ...CHANGES_TASKS,
        effects: ['tasks.change', ...(plan.kind === 'change' ? plan.effects : [])],
        uses: [{ type: TASK_SUBJECT_TYPE, id: input.taskID }],
      };
    },
    describe: async (input, tx) => {
      const plan = await readChangePlan(tx, parts, input, null);

      return {
        sentence: 'Change a task',
        ...(plan.kind === 'change' && input.accounts !== undefined
          ? { basis: JSON.stringify(plan.definition.accounts) }
          : {}),
        fields: plan.kind === 'change' ? await readCardFields(tx, parts, plan) : [],
      };
    },
    expiresAtMs: (input) =>
      input.when === undefined || input.when === null
        ? null
        : parts.waits.pickExpiresAtMs(input.when),
    apply: async (tx, input) => {
      const plan = await readChangePlan(tx, parts, input, tx.action);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      if (plan.kind === 'invalid') {
        return refuse({ kind: 'wait-refused', sentence: plan.message } as const);
      }

      const changed = await writeChange(tx, parts, { ...plan, cause: tx.action.cause });

      return changed.kind === 'refused'
        ? refuse({ kind: 'wait-refused', sentence: changed.sentence } as const)
        : done(changed);
    },
  };
}

// Each part that changes, as it will be and as it was.
async function readCardFields(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  plan: PlannedChange,
): Promise<DescriptionField[]> {
  const fields: DescriptionField[] = [{ label: 'Task', value: plan.before.name }];

  for (const one of plan.fields) {
    if (one === 'brief') {
      fields.push(
        { label: 'Brief', value: plan.words.brief, edit: { path: ['brief'], kind: 'text' } },
        { label: 'Brief before', value: plan.before.brief },
      );
    } else if (one === 'when') {
      fields.push(
        { label: 'Starts on', value: await readWait(tx, parts, plan.words) },
        { label: 'Starts on before', value: await readWait(tx, parts, plan.before) },
      );
    } else {
      fields.push(
        { label: SETTING_LABELS[one], value: formatSetting(plan.definition, one, plan.accounts) },
        {
          label: `${SETTING_LABELS[one]} before`,
          value: formatSetting(plan.task.definition, one, plan.accounts),
        },
      );
    }
  }

  return fields;
}

function readWait(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  words: DefinitionWords,
): Promise<string> {
  return words.when === null ? Promise.resolve('Nothing') : readWhenText(tx, parts, words.when);
}
