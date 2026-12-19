import { expect, test } from 'bun:test';
import { renderTranscript } from './render-transcript.ts';

test('it writes the first request of a thread whole, under its step', () => {
  const text = renderTranscript('Beans', {
    steps: [{ name: 'a picture', firstRequest: 0 }],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [
          {
            name: 'reminder_set',
            description: 'Sets a reminder.',
            inputSchema: { type: 'object' },
          },
        ],
        messages: [
          {
            role: 'user',
            blocks: [
              { kind: 'text', text: 'Here is the tray.' },
              { kind: 'image', mediaType: 'image/png', bytes: 70, digest: '1f3a9c22' },
            ],
          },
          {
            role: 'assistant',
            blocks: [
              { kind: 'reasoning', text: 'A tray of seedlings.' },
              { kind: 'text', text: 'Noted.' },
              { kind: 'call', name: 'reminder_set', input: { at: '18:00' } },
            ],
          },
          {
            role: 'result',
            name: 'reminder_set',
            isError: true,
            blocks: [{ kind: 'text', text: 'Refused.' }],
          },
        ],
      },
    ],
  });

  expect(text).toStrictEqual(
    [
      '# Beans',
      '## Request 1, conversation: a picture',
      '### System prompt',
      'You keep a garden.',
      '### Tools',
      '#### reminder_set',
      'Sets a reminder.',
      '{\n  "type": "object"\n}',
      '### Messages',
      '#### 1. User',
      'Here is the tray.',
      '[a picture, image/png, 70 bytes, sha256 1f3a9c22]',
      '#### 2. Assistant',
      '[reasoning]\nA tray of seedlings.',
      'Noted.',
      '[call reminder_set]\n{\n  "at": "18:00"\n}',
      '#### 3. Result of reminder_set, an error',
      'Refused.',
    ]
      .join('\n\n')
      .concat('\n'),
  );
});

test("it names the thread's request before it for what stayed the same", () => {
  const text = renderTranscript('Beans', {
    steps: [],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [],
        messages: [{ role: 'user', blocks: [{ kind: 'text', text: 'Hello.' }] }],
      },
      {
        thread: 'task',
        system: 'You count seeds.',
        tools: [],
        messages: [{ role: 'user', blocks: [{ kind: 'text', text: 'Count them.' }] }],
      },
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [],
        messages: [
          { role: 'user', blocks: [{ kind: 'text', text: 'Hello.' }] },
          { role: 'assistant', blocks: [{ kind: 'text', text: 'Hello again.' }] },
        ],
      },
    ],
  });

  expect(text).toStrictEqual(
    [
      '# Beans',
      '## Request 1, conversation',
      '### System prompt',
      'You keep a garden.',
      '### Tools',
      'None.',
      '### Messages',
      '#### 1. User',
      'Hello.',
      '## Request 2, task',
      '### System prompt',
      'You count seeds.',
      '### Tools',
      'None.',
      '### Messages',
      '#### 1. User',
      'Count them.',
      '## Request 3, conversation',
      '### System prompt',
      'The same as request 1.',
      '### Tools',
      'The same as request 1.',
      '### Messages',
      'Messages 1 to 1 are those of request 1.',
      '#### 2. Assistant',
      'Hello again.',
    ]
      .join('\n\n')
      .concat('\n'),
  );
});

test('it writes every message again when the request before it held others', () => {
  const text = renderTranscript('Beans', {
    steps: [],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [],
        messages: [{ role: 'user', blocks: [{ kind: 'text', text: 'Hello.' }] }],
      },
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [],
        messages: [{ role: 'user', blocks: [{ kind: 'text', text: 'A summary.' }] }],
      },
    ],
  });

  expect(text).toStrictEqual(
    [
      '# Beans',
      '## Request 1, conversation',
      '### System prompt',
      'You keep a garden.',
      '### Tools',
      'None.',
      '### Messages',
      '#### 1. User',
      'Hello.',
      '## Request 2, conversation',
      '### System prompt',
      'The same as request 1.',
      '### Tools',
      'The same as request 1.',
      '### Messages',
      '#### 1. User',
      'A summary.',
    ]
      .join('\n\n')
      .concat('\n'),
  );
});
