import { expect, test } from 'bun:test';
import { isRingTurn } from './is-ring-turn';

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
