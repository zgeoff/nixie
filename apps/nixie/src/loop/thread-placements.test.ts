import { expect, test } from 'bun:test';
import { instructions } from '@heynixie/instructions';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { THREAD_PLACEMENTS } from './thread-placements.ts';

async function setupTest() {
  const instructing = instructions({
    isOwner: () => true,
    threadPlacements: THREAD_PLACEMENTS,
    threads: {
      renderPolicy: () =>
        Promise.resolve({ kind: 'allow', reason: { text: 'The test allows it.', credits: [] } }),
      subjects: { thread: 'threads.thread' },
      readProfile: () => Promise.resolve(null),
      listSelections: () => Promise.resolve({ defaultAgentID: null, agents: [] }),
      readSelection: () => Promise.resolve(null),
    },
  });

  const testHost = await startTestHost({ features: [instructing.feature] });

  return {
    render: (facts: Parameters<typeof instructing.renderThread>[1]) =>
      testHost.read(instructing.feature, (tx) => instructing.renderThread(tx.wired, facts)),
  };
}

test('it omits write guidance when the agent has only read tools for a feature', async () => {
  const ctx = await setupTest();

  const rendered = await ctx.render({
    owner: { name: 'Robin' },
    profile: {
      agentID: 'ant',
      name: 'Ant',
      version: 3,
      persona: null,
      instructions: null,
    },
    thread: { id: 'pots' },
    memory: 'read',
    canSend: false,
    canEndSilently: false,
    features: ['memory', 'notebook'],
    tools: [
      { name: 'memory_read', description: 'Read one memory.' },
      { name: 'notebook_write', description: 'Write a note.' },
    ],
  });

  expect({
    memory: rendered.parts.find((part) => part.id === 'thread.placementMemory')?.leftOut,
    note: rendered.parts.find((part) => part.id === 'thread.placementNote')?.text,
    text: rendered.system,
  }).toStrictEqual({
    memory: 'This agent lacks the tool for this guidance.',
    note: '\n- Write a note for research, a long thought, or a page you work from.',
    text: expect.stringContaining(
      'You are Ant. You can read memory. Your memories, notes and moments are your own, unless they are marked system, which every agent sees.',
    ),
  });
});
