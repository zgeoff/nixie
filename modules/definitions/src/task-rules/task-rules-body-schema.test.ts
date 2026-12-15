import { expect, test } from 'bun:test';
import type { TaskRulesBody } from './task-rules-body-schema';
import { storedTaskRulesBodySchema, taskRulesBodySchema } from './task-rules-body-schema';

test('it reads an old grant but refuses to propose the retired effect for a task', () => {
  const body: TaskRulesBody = {
    task: {
      id: 'plan',
      name: 'Plan the garden',
      authorityHash: 'hash',
      tools: [{ name: 'notebook.write', effects: ['note'] }],
      connections: [],
    },
    changes: [],
    mayStillAsk: [],
    riskClass: 'always_ask',
  };

  expect(taskRulesBodySchema.safeParse(body).success).toBe(false);
  expect(storedTaskRulesBodySchema.parse(body)).toStrictEqual(body);
});
