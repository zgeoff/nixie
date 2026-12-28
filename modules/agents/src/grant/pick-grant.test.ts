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
])('it gives %s', (_case, tools, requester, expected) => {
  const picked = pickGrant({
    tools,
    memory: false,
    permitted: [
      { operation: 'notes.read', toolName: 'notes_read' },
      { operation: 'notes.write', toolName: 'notes_write' },
    ],
    requester,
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
      requester: { kind: 'agent', mayUse: () => true, ownOperations: null, hasSharedMemory },
    });

    expect(picked).toStrictEqual(expected);
  },
);
