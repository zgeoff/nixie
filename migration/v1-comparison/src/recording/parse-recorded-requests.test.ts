import { expect, test } from 'bun:test';
import { formatRecordedRequests } from './format-recorded-requests.ts';
import { parseRecordedRequests } from './parse-recorded-requests.ts';

test('it reads back the transcript that the recorded requests were written from', () => {
  const transcript = {
    steps: [{ name: 'a picture', firstRequest: 0 }],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [{ name: 'time_now', description: 'Tells the time.', inputSchema: {} }],
        messages: [
          {
            role: 'user' as const,
            blocks: [
              { kind: 'text' as const, text: 'Here is the tray.' },
              { kind: 'image' as const, mediaType: 'image/png', bytes: 70, digest: '1f3a9c22' },
            ],
          },
        ],
      },
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [{ name: 'time_now', description: 'Tells the time.', inputSchema: {} }],
        messages: [
          {
            role: 'user' as const,
            blocks: [
              { kind: 'text' as const, text: 'Here is the tray.' },
              { kind: 'image' as const, mediaType: 'image/png', bytes: 70, digest: '1f3a9c22' },
            ],
          },
          {
            role: 'assistant' as const,
            blocks: [{ kind: 'call' as const, name: 'time_now', input: {} }],
          },
          {
            role: 'result' as const,
            name: 'time_now',
            isError: false,
            blocks: [{ kind: 'text' as const, text: '18:00' }],
          },
        ],
      },
    ],
  };

  expect(parseRecordedRequests(formatRecordedRequests(transcript))).toStrictEqual(transcript);
});

test('it writes each system prompt, tool and message once', () => {
  const text = formatRecordedRequests({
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
        messages: [
          { role: 'user', blocks: [{ kind: 'text', text: 'Hello.' }] },
          { role: 'assistant', blocks: [{ kind: 'text', text: 'Hello again.' }] },
        ],
      },
    ],
  });

  expect(text).toStrictEqual(
    [
      '{',
      '"steps": [],',
      '"systems": [\n"You keep a garden."\n],',
      '"tools": [\n\n],',
      '"messages": [',
      '{"role":"user","blocks":[{"kind":"text","text":"Hello."}]},',
      '{"role":"assistant","blocks":[{"kind":"text","text":"Hello again."}]}',
      '],',
      '"requests": [',
      '{"thread":"conversation","system":0,"tools":[],"messages":[0]},',
      '{"thread":"conversation","system":0,"tools":[],"messages":[0,1]}',
      ']',
      '}',
      '',
    ].join('\n'),
  );
});
