import { expect, test } from 'bun:test';
import { buildSilentEndTool } from '@heynixie/sessions/turn';
import { conversationTaskID } from '@heynixie/tasks/task';
import { capitalizeFirst } from '@heynixie/wire/text';
import { buildTaskMessaging } from './build-task-messaging';
import { ownerConfigSchema } from './owner-config-schema';

test('it lists the conversation with the owner and agent names', () => {
  expect(
    buildTaskMessaging({
      owner: { name: 'Rowan' },
      agent: { names: ['Pip', 'Pippin'] },
      tasks: { messaging: { hopLimit: 7 } },
    }),
  ).toStrictEqual({
    directory: [
      {
        taskID: conversationTaskID,
        name: 'Conversation',
        brief: 'Talks with Rowan and answers each message.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 7,
    ownerName: 'Rowan',
    agentName: 'Pip',
  });
});

test('it names the owner with the name the config holds, as given', () => {
  expect(
    buildTaskMessaging({
      owner: { name: 'your human' },
      agent: { names: [] },
      tasks: { messaging: { hopLimit: 20 } },
    }),
  ).toStrictEqual({
    directory: [
      {
        taskID: conversationTaskID,
        name: 'Conversation',
        brief: 'Talks with your human and answers each message.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'your human',
    agentName: null,
  });
});

test.each([
  ['a config with no owner name', {}, 'no reply to your human and no task message'],
  ['a config with an owner name', { name: 'Rowan' }, 'no reply to Rowan and no task message'],
])('it hands the silent-end tool the owner name of %s', (_title, owner, expected) => {
  const config = ownerConfigSchema.parse(owner);

  const messaging = buildTaskMessaging({
    owner: config,
    agent: { names: [] },
    tasks: { messaging: { hopLimit: 20 } },
  });

  expect(buildSilentEndTool(messaging).description).toInclude(expected);
});

test('it hands a sentence-start use the owner name with a capital', () => {
  const messaging = buildTaskMessaging({
    owner: ownerConfigSchema.parse({}),
    agent: { names: [] },
    tasks: { messaging: { hopLimit: 20 } },
  });

  expect(capitalizeFirst(messaging.ownerName)).toBe('Your human');
});
