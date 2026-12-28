import { expect, test } from 'bun:test';
import { pickCreationRuling } from './pick-creation-ruling.ts';

test('it asks about a request for a new agent that the policy under it allows', () => {
  const ruling = pickCreationRuling(
    {
      actor: { id: 'helper', label: 'Slate' },
      operation: 'agents.create',
      check: { kind: 'new' },
      atMs: 1000,
    },
    { kind: 'allow', reason: { text: 'a rule of yours allows it', credits: [] } },
    { isOwner: () => false, creationQuestionLimitMs: 500 },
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
    { isOwner: () => isOwner, creationQuestionLimitMs: 500 },
  );

  expect(ruling).toStrictEqual({ kind, reason: { text: 'as ruled', credits: [] } });
});
