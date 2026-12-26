import { expect, test } from 'bun:test';
import { maskCitedIDs } from './mask-cited-ids.ts';

test('it masks each record a call cites, and leaves the rest of the call', () => {
  const transcript = {
    steps: [{ name: 'a memory write', firstRequest: 0 }],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [],
        messages: [
          {
            role: 'assistant' as const,
            blocks: [
              { kind: 'text' as const, text: 'Keeping it.' },
              {
                kind: 'call' as const,
                name: 'memory_remember',
                input: { gist: 'Peas go 3 cm deep', sourceIDs: ['k4b2q', 'p9xa1'] },
              },
              { kind: 'call' as const, name: 'memory_recall', input: { query: 'peas' } },
            ],
          },
        ],
      },
    ],
  };

  expect(maskCitedIDs(transcript)).toStrictEqual({
    steps: [{ name: 'a memory write', firstRequest: 0 }],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [],
        messages: [
          {
            role: 'assistant',
            blocks: [
              { kind: 'text', text: 'Keeping it.' },
              {
                kind: 'call',
                name: 'memory_remember',
                input: { gist: 'Peas go 3 cm deep', sourceIDs: ['<id>', '<id>'] },
              },
              { kind: 'call', name: 'memory_recall', input: { query: 'peas' } },
            ],
          },
        ],
      },
    ],
  });
});
