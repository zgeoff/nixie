import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { agents } from '../agents.ts';
import { pickCreationRuling } from './pick-creation-ruling.ts';

test.each([
  ['with creation approval', { creationApproval: { questionLimitMs: 500 } }, 'asked'],
  ['without it', {}, 'done'],
] as const)(
  "it rules on another actor's allowed request for a new agent, %s",
  async (_case, config, expected) => {
    const owner = { id: 'owner', label: 'you' };
    const assistant = { id: 'assistant', label: 'the assistant' };

    const registry = agents({
      isOwner: (actor) => actor.id === owner.id,
      ownerName: 'Kit',
      originalActor: assistant,
      installedActors: [owner, assistant],
      listPermitted: () => [],
      keptOperations: [],
      memoryOperations: [],
      ...config,
    });

    const testHost = await startTestHost({
      features: [registry.feature],
      actors: [owner, assistant],
      findActor: registry.directory.findActor,
      policy: registry.guardPolicy(() =>
        Promise.resolve({ kind: 'allow', reason: { text: 'a rule allows it', credits: [] } }),
      ),
    });

    const result = await testHost.host
      .capability(assistant, ['agents.create'])
      .act('agents.create', { name: 'Slate' });

    expect(result.kind).toBe(expected);
  },
);

test('it asks about a request for a new agent that the policy under it allows', () => {
  const ruling = pickCreationRuling(
    {
      actor: { id: 'helper', label: 'Slate' },
      operation: 'agents.create',
      check: { kind: 'new' },
      atMs: 1000,
    },
    { kind: 'allow', reason: { text: 'a rule of yours allows it', credits: [] } },
    { isOwner: () => false, creationApproval: { questionLimitMs: 500 } },
  );

  expect(ruling).toStrictEqual({
    kind: 'ask',
    reason: { text: 'a new agent always asks', credits: [] },
    expiresAtMs: 1500,
  });
});

test.each([
  ["the user's own create", 'agents.create', true, 'allow'],
  ['another operation', 'agents.list', false, 'allow'],
  ['a refused create', 'agents.create', false, 'deny'],
  ['a create that asks already', 'agents.create', false, 'ask'],
] as const)('it keeps the ruling on %s', (_name, operation, isOwner, kind) => {
  const ruling = pickCreationRuling(
    { actor: { id: 'kit', label: 'Kit' }, operation, check: { kind: 'new' }, atMs: 1000 },
    { kind, reason: { text: 'as ruled', credits: [] } },
    { isOwner: () => isOwner, creationApproval: { questionLimitMs: 500 } },
  );

  expect(ruling).toStrictEqual({ kind, reason: { text: 'as ruled', credits: [] } });
});
