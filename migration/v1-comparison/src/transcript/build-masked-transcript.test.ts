import { expect, test } from 'bun:test';
import { buildMaskedTranscript } from './build-masked-transcript.ts';

test('it masks the text in every part of a request, and leaves pictures and names as they are', () => {
  const masked = buildMaskedTranscript(
    {
      steps: [{ name: 'a reminder', firstRequest: 0 }],
      requests: [
        {
          thread: 'conversation',
          system: 'You keep bed 7.',
          tools: [
            {
              name: 'reminder_set_7',
              description: 'Sets reminder 7.',
              inputSchema: { type: 'object', examples: ['7 am', 7] },
            },
          ],
          messages: [
            {
              role: 'user',
              blocks: [
                { kind: 'text', text: 'Bed 7.' },
                { kind: 'image', mediaType: 'image/png', bytes: 7, digest: '7a7a7a7a' },
              ],
            },
            {
              role: 'assistant',
              blocks: [
                { kind: 'reasoning', text: 'Bed 7 again.' },
                { kind: 'call', name: 'reminder_set_7', input: { at: '7:00', beds: [7, '7'] } },
              ],
            },
            {
              role: 'result',
              name: 'reminder_set_7',
              isError: false,
              blocks: [{ kind: 'text', text: 'Set for 7.' }],
            },
          ],
        },
      ],
    },
    (text) => text.replaceAll('7', '#'),
  );

  expect(masked).toStrictEqual({
    steps: [{ name: 'a reminder', firstRequest: 0 }],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep bed #.',
        tools: [
          {
            name: 'reminder_set_7',
            description: 'Sets reminder #.',
            inputSchema: { type: 'object', examples: ['# am', 7] },
          },
        ],
        messages: [
          {
            role: 'user',
            blocks: [
              { kind: 'text', text: 'Bed #.' },
              { kind: 'image', mediaType: 'image/png', bytes: 7, digest: '7a7a7a7a' },
            ],
          },
          {
            role: 'assistant',
            blocks: [
              { kind: 'reasoning', text: 'Bed # again.' },
              { kind: 'call', name: 'reminder_set_7', input: { at: '#:00', beds: [7, '#'] } },
            ],
          },
          {
            role: 'result',
            name: 'reminder_set_7',
            isError: false,
            blocks: [{ kind: 'text', text: 'Set for #.' }],
          },
        ],
      },
    ],
  });
});
