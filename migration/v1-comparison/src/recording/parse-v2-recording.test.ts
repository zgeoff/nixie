import { expect, test } from 'bun:test';
import { parseV2Recording } from './parse-v2-recording.ts';

test('it reads each step and request, and names a request from a task as the task’s', () => {
  const recording = {
    steps: [{ name: 'a task', firstRequest: 0 }],
    requests: [
      {
        cacheKey: 'a-key',
        system: 'You keep a garden.',
        tools: [{ name: 'tasks_start', description: 'Starts a task.', inputSchema: {} }],
        messages: [
          { role: 'user', text: 'Count the seeds.' },
          {
            role: 'assistant',
            source: { provider: 'scripted', api: 'anthropic-messages', model: 'orchard-large' },
            content: [
              { type: 'reasoning', text: 'A count.' },
              { type: 'text', text: 'Starting.' },
              { type: 'tool-use', id: 'call-1', name: 'tasks_start', input: { name: 'Seeds' } },
            ],
          },
          {
            role: 'result',
            toolUseID: 'call-1',
            name: 'tasks_start',
            isError: true,
            text: 'Asked.',
          },
        ],
      },
      {
        cacheKey: 'b-key',
        system: 'You are "Seeds", a task working for your human.',
        tools: [],
        messages: [{ role: 'user', text: 'Count them.' }],
      },
    ],
  };

  expect(parseV2Recording(recording)).toStrictEqual({
    steps: [{ name: 'a task', firstRequest: 0 }],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [{ name: 'tasks_start', description: 'Starts a task.', inputSchema: {} }],
        messages: [
          { role: 'user', blocks: [{ kind: 'text', text: 'Count the seeds.' }] },
          {
            role: 'assistant',
            blocks: [
              { kind: 'reasoning', text: 'A count.' },
              { kind: 'text', text: 'Starting.' },
              { kind: 'call', name: 'tasks_start', input: { name: 'Seeds' } },
            ],
          },
          {
            role: 'result',
            name: 'tasks_start',
            isError: true,
            blocks: [{ kind: 'text', text: 'Asked.' }],
          },
        ],
      },
      {
        thread: 'task',
        system: 'You are "Seeds", a task working for your human.',
        tools: [],
        messages: [{ role: 'user', blocks: [{ kind: 'text', text: 'Count them.' }] }],
      },
    ],
  });
});

test('it refuses a request with a field it neither reads nor ignores', () => {
  const recording = {
    steps: [{ name: 'a greeting', firstRequest: 0 }],
    requests: [
      {
        cacheKey: 'a-key',
        system: 'You keep a garden.',
        tools: [],
        messages: [{ role: 'user', text: 'Hello.', files: [] }],
      },
    ],
  };

  expect(() => parseV2Recording(recording)).toThrow();
});

test('it refuses a result that answers no earlier tool use of its name', () => {
  const recording = {
    steps: [{ name: 'a search', firstRequest: 0 }],
    requests: [
      {
        cacheKey: 'a-key',
        system: 'You keep a garden.',
        tools: [],
        messages: [
          {
            role: 'assistant',
            source: { provider: 'scripted', api: 'anthropic-messages', model: 'orchard-large' },
            content: [{ type: 'tool-use', id: 'call-1', name: 'memory_recall', input: {} }],
          },
          {
            role: 'result',
            toolUseID: 'call-1',
            name: 'notebook_find',
            isError: false,
            text: 'None.',
          },
        ],
      },
    ],
  };

  expect(() => parseV2Recording(recording)).toThrowWithMessage(Error, /each result answers/u);
});

test('it reads the pictures of a message and of a result, each after its text', () => {
  const recording = {
    steps: [{ name: 'a look', firstRequest: 0 }],
    requests: [
      {
        cacheKey: 'a-key',
        system: 'You keep a garden.',
        tools: [],
        messages: [
          {
            role: 'user',
            text: 'Which bean?\n<dropped-image n="1"/>',
            pictures: [
              { marker: '<dropped-image n="1"/>', mediaType: 'image/png', data: 'YmVhbg==' },
            ],
          },
          {
            role: 'assistant',
            source: { provider: 'scripted', api: 'anthropic-messages', model: 'orchard-large' },
            content: [{ type: 'tool-use', id: 'call-1', name: 'files_look', input: {} }],
          },
          {
            role: 'result',
            toolUseID: 'call-1',
            name: 'files_look',
            isError: false,
            text: 'Shown.',
            pictures: [{ mediaType: 'image/jpeg', data: 'cG9k' }],
          },
        ],
      },
    ],
  };

  const [request] = parseV2Recording(recording).requests;

  expect(request?.messages.map((message) => message.blocks)).toStrictEqual([
    [
      { kind: 'text', text: 'Which bean?\n<dropped-image n="1"/>' },
      {
        kind: 'image',
        mediaType: 'image/png',
        bytes: 4,
        digest: expect.stringMatching(/^[0-9a-f]{8}$/u),
      },
    ],
    [{ kind: 'call', name: 'files_look', input: {} }],
    [
      { kind: 'text', text: 'Shown.' },
      {
        kind: 'image',
        mediaType: 'image/jpeg',
        bytes: 3,
        digest: expect.stringMatching(/^[0-9a-f]{8}$/u),
      },
    ],
  ]);
});
