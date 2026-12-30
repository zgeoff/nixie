import { expect, test } from 'bun:test';
import { renderAgentChange, renderOtherAgents } from './render-agent-change.ts';

test.each([
  {
    title: 'one that joined',
    before: [],
    now: [{ id: 'a-1', name: 'Wren' }],
    text: 'Wren joined this thread. The other agent in this thread is Wren.',
  },
  {
    title: 'the last one that left',
    before: [{ id: 'a-1', name: 'Wren' }],
    now: [],
    text: 'Wren left this thread. No other agents are in this thread.',
  },
  {
    title: 'one that took the place of another',
    before: [{ id: 'a-1', name: 'Wren' }],
    now: [{ id: 'a-2', name: 'Teal' }],
    text: 'Teal joined this thread. Wren left this thread. The other agent in this thread is Teal.',
  },
  {
    title: 'one that left and joined again',
    before: [
      { id: 'a-1', name: 'Wren' },
      { id: 'a-2', name: 'Teal' },
    ],
    now: [
      { id: 'a-3', name: 'Wren' },
      { id: 'a-2', name: 'Teal' },
    ],
    text: 'Wren left this thread and joined again, without what it read here before.',
  },
  {
    title: 'one that joined again as another left',
    before: [
      { id: 'a-1', name: 'Wren' },
      { id: 'a-2', name: 'Teal' },
    ],
    now: [{ id: 'a-3', name: 'Wren' }],
    text: 'Wren left this thread and joined again, without what it read here before. Teal left this thread. The other agent in this thread is Wren.',
  },
  {
    title: 'a new name',
    before: [
      { id: 'a-1', name: 'Wren' },
      { id: 'a-2', name: 'Teal' },
    ],
    now: [
      { id: 'a-1', name: 'Heron' },
      { id: 'a-2', name: 'Teal' },
    ],
    text: 'Wren is now called Heron.',
  },
  {
    title: 'nothing when the same agents come in another order',
    before: [
      { id: 'a-1', name: 'Wren' },
      { id: 'a-2', name: 'Teal' },
    ],
    now: [
      { id: 'a-2', name: 'Teal' },
      { id: 'a-1', name: 'Wren' },
    ],
    text: null,
  },
])('#renderAgentChange tells of $title', (row) => {
  expect(renderAgentChange(row.before, row.now)).toBe(row.text);
});

test('#renderOtherAgents names every agent in one sentence', () => {
  const agents = [
    { id: 'a-1', name: 'Wren' },
    { id: 'a-2', name: 'Teal' },
  ];

  expect(renderOtherAgents(agents)).toBe('The other agents in this thread are Wren and Teal.');
});
