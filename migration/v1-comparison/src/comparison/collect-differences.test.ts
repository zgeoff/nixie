import { expect, test } from 'bun:test';
import { collectDifferences } from './collect-differences.ts';

test('it lists each prompt, tool and step message that only one side sent', () => {
  const differences = collectDifferences(
    {
      steps: [
        { name: 'a greeting', firstRequest: 0 },
        { name: 'a reminder', firstRequest: 1 },
      ],
      requests: [
        {
          thread: 'conversation',
          system: 'You keep a garden.',
          tools: [{ name: 'time_now', description: 'Tells the time.', inputSchema: {} }],
          messages: [{ role: 'user', blocks: [{ kind: 'text', text: 'Hello.' }] }],
        },
        {
          thread: 'conversation',
          system: 'You keep a garden.',
          tools: [{ name: 'time_now', description: 'Tells the time.', inputSchema: {} }],
          messages: [
            { role: 'user', blocks: [{ kind: 'text', text: 'Hello.' }] },
            { role: 'assistant', blocks: [{ kind: 'text', text: 'Set.' }] },
          ],
        },
      ],
    },
    {
      steps: [
        { name: 'a greeting', firstRequest: 0 },
        { name: 'a reminder', firstRequest: 1 },
      ],
      requests: [
        {
          thread: 'conversation',
          system: 'You tend a garden.',
          tools: [{ name: 'time_now', description: 'Tells the time.', inputSchema: {} }],
          messages: [{ role: 'user', blocks: [{ kind: 'text', text: 'Hello.' }] }],
        },
        {
          thread: 'conversation',
          system: 'You tend a garden.',
          tools: [{ name: 'time_now', description: 'Tells the time.', inputSchema: {} }],
          messages: [
            { role: 'user', blocks: [{ kind: 'text', text: 'Hello.' }] },
            { role: 'assistant', blocks: [{ kind: 'text', text: 'Set for six.' }] },
            { role: 'assistant', blocks: [{ kind: 'text', text: 'Set for six.' }] },
          ],
        },
      ],
    },
  );

  expect(differences).toStrictEqual([
    {
      side: 'v1',
      thread: 'conversation',
      part: 'the system prompt',
      step: null,
      text: 'You keep a garden.',
    },
    {
      side: 'v2',
      thread: 'conversation',
      part: 'the system prompt',
      step: null,
      text: 'You tend a garden.',
    },
    {
      side: 'v1',
      thread: 'conversation',
      part: 'a message',
      step: 'a reminder',
      text: '#### Assistant\n\nSet.',
    },
    {
      side: 'v2',
      thread: 'conversation',
      part: 'a message',
      step: 'a reminder',
      text: '#### Assistant\n\nSet for six.',
    },
    {
      side: 'v2',
      thread: 'conversation',
      part: 'a message',
      step: 'a reminder',
      text: '#### Assistant\n\nSet for six.',
    },
  ]);
});

test('it counts every message of a request whose history was rebuilt as added', () => {
  const firstRequest = {
    thread: 'conversation',
    system: 'You keep a garden.',
    tools: [],
    messages: [{ role: 'user' as const, blocks: [{ kind: 'text' as const, text: 'Hello.' }] }],
  };

  const v1 = {
    steps: [{ name: 'a compaction', firstRequest: 0 }],
    requests: [
      firstRequest,
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [],
        messages: [
          { role: 'user' as const, blocks: [{ kind: 'text' as const, text: 'A summary.' }] },
        ],
      },
    ],
  };

  const v2 = {
    steps: [{ name: 'a compaction', firstRequest: 0 }],
    requests: [firstRequest],
  };

  expect(collectDifferences(v1, v2)).toStrictEqual([
    {
      side: 'v1',
      thread: 'conversation',
      part: 'a message',
      step: 'a compaction',
      text: '#### User\n\nA summary.',
    },
  ]);
});

test('it refuses two runs whose steps differ', () => {
  expect(() =>
    collectDifferences(
      { steps: [{ name: 'a greeting', firstRequest: 0 }], requests: [] },
      { steps: [{ name: 'a reminder', firstRequest: 0 }], requests: [] },
    ),
  ).toThrow('v1 and v2 ran the same steps of the script');
});
