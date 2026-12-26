import { expect, test } from 'bun:test';
import { parseV1Recording } from './parse-v1-recording.ts';

test('it reads each step and request frame, and names each result by its call', () => {
  const frames = [
    {
      type: 'request',
      request: 7,
      profile: { model: 'claude-test-1' },
      input: {
        cacheKey: 'a-key',
        system: 'You keep a garden.',
        tools: [{ name: 'reminder_set', description: 'Sets a reminder.', inputSchema: {} }],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Here is the tray.' },
              { type: 'image', mediaType: 'image/png', data: 'AAECAw==' },
            ],
          },
          {
            role: 'assistant',
            source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
            content: [
              { type: 'call', id: 'toolu_1', name: 'time_now', input: {} },
              { type: 'call', id: 'toolu_2', name: 'reminder_set', input: { at: '18:00' } },
            ],
          },
          { role: 'result', call: 1, isError: false, content: [{ type: 'text', text: 'Set.' }] },
        ],
      },
    },
    { type: 'abort', request: 7 },
  ];

  expect(
    parseV1Recording({ steps: [{ name: 'a reminder', firstRequest: 0 }], frames }),
  ).toStrictEqual({
    steps: [{ name: 'a reminder', firstRequest: 0 }],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [{ name: 'reminder_set', description: 'Sets a reminder.', inputSchema: {} }],
        messages: [
          {
            role: 'user',
            blocks: [
              { kind: 'text', text: 'Here is the tray.' },
              { kind: 'image', mediaType: 'image/png', bytes: 4, digest: '054edec1' },
            ],
          },
          {
            role: 'assistant',
            blocks: [
              { kind: 'call', name: 'time_now', input: {} },
              { kind: 'call', name: 'reminder_set', input: { at: '18:00' } },
            ],
          },
          {
            role: 'result',
            name: 'reminder_set',
            isError: false,
            blocks: [{ kind: 'text', text: 'Set.' }],
          },
        ],
      },
    ],
  });
});

test("it names a request whose system prompt is a task's as the task's", () => {
  const frames = [
    {
      type: 'request',
      input: {
        system: 'You are a task working for your human.',
        tools: [],
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Count the seeds.' }] }],
      },
    },
  ];

  expect(parseV1Recording({ steps: [], frames })).toStrictEqual({
    steps: [],
    requests: [
      {
        thread: 'task',
        system: 'You are a task working for your human.',
        tools: [],
        messages: [{ role: 'user', blocks: [{ kind: 'text', text: 'Count the seeds.' }] }],
      },
    ],
  });
});

test('it refuses a result whose call no message before made', () => {
  const frames = [
    {
      type: 'request',
      input: {
        system: 'You keep a garden.',
        tools: [],
        messages: [{ role: 'result', call: 0, isError: false, content: [] }],
      },
    },
  ];

  expect(() => parseV1Recording({ steps: [], frames })).toThrow(
    'a result names call 0, which no message before made',
  );
});
