import { expect, test } from 'bun:test';
import { isRingTurn } from './is-ring-turn';

test('it keeps the ring reply queued for the turn that loaded the deferred ring tool', () => {
  const body = {
    tools: [{ name: 'mcp__nixie__task_start' }],
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            content: [{ type: 'tool_reference', tool_name: 'mcp__nixie__call_ring' }],
          },
        ],
      },
      { role: 'system', content: 'Tools available on demand.' },
    ],
  };

  expect(isRingTurn(body)).toBe(true);
});

test.each([
  {
    name: 'a conversation turn whose last message asks to ring',
    tools: ['mcp__nixie__task_start'],
    last: 'Ring me when the bread is out of the oven.',
    isRing: true,
  },
  {
    name: 'a conversation turn whose last message is the ring result',
    tools: ['mcp__nixie__task_start'],
    last: '{"callID":"cq4t7w","ringing":true}',
    isRing: true,
  },
  {
    name: 'a conversation turn on another message',
    tools: ['mcp__nixie__task_start'],
    last: 'Sam answered the call.',
    isRing: false,
  },
  {
    name: "a call's turn that asks to ring",
    tools: ['mcp__nixie__time_now'],
    last: 'Ring me when the bread is out of the oven.',
    isRing: false,
  },
])('#isRingTurn reads $name', (row) => {
  const body = {
    tools: row.tools.map((name) => ({ name })),
    messages: [{ role: 'user', content: row.last }],
  };

  expect(isRingTurn(body)).toBe(row.isRing);
});

test('#isRingTurn reads the request to ring past the system message that lists the deferred tools after it', () => {
  const body = {
    tools: [{ name: 'mcp__nixie__task_start' }],
    messages: [
      { role: 'user', content: 'Ring me when the bread is out of the oven.' },
      { role: 'system', content: 'mcp__nixie__call_ring\nmcp__nixie__reminder_cancel' },
    ],
  };

  expect(isRingTurn(body)).toBe(true);
});
