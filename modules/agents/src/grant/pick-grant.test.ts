import { expect, test } from 'bun:test';
import { pickGrant } from './pick-grant.ts';
import type { PickedGrant, Requester } from './pick-grant.ts';

test.each<[string, readonly string[], Requester, PickedGrant]>([
  [
    'the user each permitted tool, once',
    ['notes_write', 'notes_read', 'notes_read'],
    { kind: 'owner' },
    { kind: 'granted', operations: ['notes.read', 'notes.write'] },
  ],
  [
    'no one a tool that is not permitted',
    ['notes_read', 'vault_open'],
    { kind: 'owner' },
    { kind: 'unknown-tools', tools: ['vault_open'], available: ['notes_read', 'notes_write'] },
  ],
  [
    'an agent no tool that it may not use now',
    ['notes_read', 'notes_write'],
    {
      kind: 'agent',
      mayUse: (operation) => operation === 'notes.read',
      ownOperations: null,
      hasSharedMemory: true,
    },
    { kind: 'beyond-your-access', tools: ['notes_write'] },
  ],
  [
    'an agent no tool outside the ones it was given',
    ['notes_read', 'notes_write'],
    { kind: 'agent', mayUse: () => true, ownOperations: ['notes.write'], hasSharedMemory: true },
    { kind: 'beyond-your-access', tools: ['notes_read'] },
  ],
  [
    'an agent nothing when it asks for nothing',
    [],
    { kind: 'agent', mayUse: () => false, ownOperations: [], hasSharedMemory: false },
    { kind: 'granted', operations: [] },
  ],
  ['an unknown requester nothing', [], { kind: 'unknown' }, { kind: 'unknown-requester' }],
  [
    'an agent that asks for no real tool only the ones it could give',
    ['vault_open'],
    {
      kind: 'agent',
      mayUse: (operation) => operation === 'notes.read',
      ownOperations: null,
      hasSharedMemory: true,
    },
    { kind: 'unknown-tools', tools: ['vault_open'], available: ['notes_read'] },
  ],
])('it gives %s', (_case, tools, requester, expected) => {
  const picked = pickGrant({
    tools,
    memory: false,
    permitted: [
      { operation: 'notes.read', toolName: 'notes_read' },
      { operation: 'notes.write', toolName: 'notes_write' },
    ],
    memoryOperations: [],
    requester,
  });

  expect(picked).toStrictEqual(expected);
});

test.each<[string, boolean, boolean, PickedGrant]>([
  [
    'refuses a tool that needs shared memory when none is asked for',
    false,
    true,
    { kind: 'needs-shared-memory', tools: ['memory_open'] },
  ],
  ['gives it with shared memory', true, true, { kind: 'granted', operations: ['shelf.open'] }],
  [
    'keeps it from an agent that has no shared memory to give',
    true,
    false,
    { kind: 'beyond-your-access', tools: ['memory_open'] },
  ],
])('it %s', (_case, memory, hasSharedMemory, expected) => {
  const picked = pickGrant({
    tools: ['memory_open'],
    memory,

    // The tool reaches the shared memory through what comes with it.
    permitted: [{ operation: 'shelf.open', toolName: 'memory_open', covers: ['shelf.recall'] }],
    memoryOperations: ['shelf.recall'],
    requester: { kind: 'agent', mayUse: () => true, ownOperations: null, hasSharedMemory },
  });

  expect(picked).toStrictEqual(expected);
});

test.each<[boolean, PickedGrant]>([
  [false, { kind: 'no-shared-memory' }],
  [true, { kind: 'granted', operations: [] }],
])(
  'it gives shared memory to the agent of one that asks only if it has it: %p',
  (hasSharedMemory, expected) => {
    const picked = pickGrant({
      tools: [],
      memory: true,
      permitted: [],
      memoryOperations: [],
      requester: { kind: 'agent', mayUse: () => true, ownOperations: null, hasSharedMemory },
    });

    expect(picked).toStrictEqual(expected);
  },
);
