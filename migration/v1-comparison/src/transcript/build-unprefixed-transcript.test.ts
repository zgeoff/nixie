import { expect, test } from 'bun:test';
import type { Transcript } from '../types.ts';
import { buildUnprefixedTranscript } from './build-unprefixed-transcript.ts';

test('#buildUnprefixedTranscript drops the prefix from tools, calls and results', () => {
  const transcript: Transcript = {
    steps: [{ name: 'a watering', firstRequest: 0 }],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [{ name: 'mcp__nixie__water_bed', description: 'Waters a bed.', inputSchema: {} }],
        messages: [
          { role: 'user', blocks: [{ kind: 'text', text: 'Water the beds.' }] },
          {
            role: 'assistant',
            blocks: [{ kind: 'call', name: 'mcp__nixie__water_bed', input: { bed: 3 } }],
          },
          {
            role: 'result',
            name: 'mcp__nixie__water_bed',
            isError: false,
            blocks: [{ kind: 'text', text: 'Watered.' }],
          },
        ],
      },
    ],
  };

  expect(buildUnprefixedTranscript(transcript)).toStrictEqual({
    steps: [{ name: 'a watering', firstRequest: 0 }],
    requests: [
      {
        thread: 'conversation',
        system: 'You keep a garden.',
        tools: [{ name: 'water_bed', description: 'Waters a bed.', inputSchema: {} }],
        messages: [
          { role: 'user', blocks: [{ kind: 'text', text: 'Water the beds.' }] },
          { role: 'assistant', blocks: [{ kind: 'call', name: 'water_bed', input: { bed: 3 } }] },
          {
            role: 'result',
            name: 'water_bed',
            isError: false,
            blocks: [{ kind: 'text', text: 'Watered.' }],
          },
        ],
      },
    ],
  });
});
