import { expect, test } from 'bun:test';
import { buildMockTaskStartBounds } from '../test-utils/build-mock-task-start-bounds';
import { planSandboxStart } from './sandbox-runner';

test('it plans a child start with the pins of the starter for the tools the child gets, and for no other connection', () => {
  const plan = planSandboxStart(
    { name: 'Tide check', brief: 'Check the tides.', tools: ['gmail.search'] },
    {
      tools: ['task.list', 'task.message', 'time.now', 'gmail.search'],
      memory: 'none',
      persona: 'default',
      log: 'own',
      skills: [],
      connectionPins: { 'gmail.search': ['k3x9m2p7qa'], 'time.now': ['p8d2v6n4rc'] },
    },
    buildMockTaskStartBounds(),
  );

  expect(plan).toMatchObject({
    status: 'planned',
    options: { connectionPins: { 'gmail.search': ['k3x9m2p7qa'] } },
  });
});
