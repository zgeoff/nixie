import { expect, test } from 'bun:test';
import { toInstalledRead } from './to-installed-read.ts';

test('it names the original agent by the label of the installed assistant, with no model', () => {
  const item = {
    item: { type: 'agents.agent', id: 'agent-1' },
    shortID: 'agn_1',
    version: 1,
    firstVersion: 1,
    state: 'active',
    flags: [],
    atMs: 1000,
    actorID: 'owner',
    eventID: 'event-1',
  } as const;

  const body = {
    name: 'the assistant',
    persona: null,
    instructions: null,
    model: 'pebble',
    sharedMemory: true,
    operations: [],
  };

  const read = toInstalledRead(
    { actor_id: 'assistant', is_original: 1 },
    { kind: 'found', item: { ...item, body } },
    { id: 'assistant', label: 'Wren' },
  );

  expect(read).toStrictEqual({
    kind: 'found',
    item: { ...item, body: { ...body, name: 'Wren', model: null } },
  });
});

test.each([
  ['an added agent', 'helper', 0],
  ['an original agent of another assistant', 'earlier-assistant', 1],
])('it keeps the stored settings of %s', (_case, actorID, isOriginal) => {
  const stored = {
    kind: 'found',
    item: {
      item: { type: 'agents.agent', id: 'agent-1' },
      shortID: 'agn_1',
      version: 1,
      firstVersion: 1,
      state: 'active',
      flags: [],
      atMs: 1000,
      actorID: 'owner',
      eventID: 'event-1',
      body: {
        name: 'Slate',
        persona: null,
        instructions: null,
        model: 'pebble',
        sharedMemory: false,
        operations: [],
      },
    },
  } as const;

  const read = toInstalledRead({ actor_id: actorID, is_original: isOriginal }, stored, {
    id: 'assistant',
    label: 'Wren',
  });

  expect(read).toBe(stored);
});
