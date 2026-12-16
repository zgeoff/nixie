import { expect, test } from 'bun:test';
import { buildHostHeldName, buildLegacyHostHeldName } from '@heynixie/credentials';
import { buildMockLoopProfile } from '@heynixie/models/test-utils';
import { createTestClient, sendClientMessage, startInProcessNixie } from '../test-utils';
import { collectHostHeldNames } from './collect-host-held-names';

async function setupTest() {
  const nixie = await startInProcessNixie({
    hasStarterRules: false,
  });

  await nixie.waitForLogEvent('ready');

  const api = await createTestClient(nixie);

  return {
    nixie,
    api,
  };
}

test('it holds a define that sets self notes for a passkey, and applies nothing without one', async () => {
  const ctx = await setupTest();

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.define',
        input: {
          name: 'Tidy the notes',
          brief: 'Write down what you notice about yourself.',
          memory: 'self_notes',
          trigger: { at: '2030-01-01T00:00:00Z' },
        },
      },
    },
    { text: 'I asked you first.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Hello there.' }, 'I asked you first.');

  const listed = await ctx.api.client.approvals.listItems();

  const answered = await ctx.api.client.approvals.answerProposals({
    answers: listed.items.map((item) => ({
      proposalID: item.proposal.proposalID,
      actionHash: item.proposal.actionHash,
      choice: 'approve' as const,
      clientActionID: crypto.randomUUID(),
    })),
  });

  const inForce = await ctx.api.client.definitions.listTasks();

  const hasDefinition = inForce.definitions.some(
    (definition) => definition.name === 'Tidy the notes',
  );

  expect({
    held: listed.items.map((item) => [item.proposal.cause, item.passkeyChoices]),
    answered: answered.results.map((result) => ('error' in result ? result.error : 'ok')),
    hasDefinition,
  }).toStrictEqual({
    held: [['always_ask', ['approve']]],
    answered: ['PASSKEY_REQUIRED'],
    hasDefinition: false,
  });
});

test('#collectHostHeldNames names the secret of a profile the secrets file lacks under its credential and under its profile, and none for a stored key', () => {
  const held = buildMockLoopProfile({ id: 'held', credential: 'deployment:missing' });
  const stored = buildMockLoopProfile({ id: 'stored', credential: 'stored:work-key' });

  const names = collectHostHeldNames(
    { profiles: { held, stored } },
    { resolveCredential: () => null },
  );

  const request = {
    profileID: 'held',
    credential: 'deployment:missing',
    heldBy: 'credential',
    header: 'x-api-key',
    host: new URL(held.baseURL).hostname,
  } as const;

  expect(names).toStrictEqual([buildHostHeldName(request), buildLegacyHostHeldName(request)]);
});

test('#collectHostHeldNames names one secret for a plan profile, which keeps a secret of its own', () => {
  const plan = buildMockLoopProfile({
    id: 'plan',
    api: 'openai-responses',
    baseURL: 'https://chatgpt.com',
    credential: 'deployment:plan',
    planLogin: true,
  });

  const names = collectHostHeldNames({ profiles: { plan } }, { resolveCredential: () => null });

  expect(names).toHaveLength(1);
});

test('#collectHostHeldNames names one secret for profiles that share a credential, header and host', () => {
  const first = buildMockLoopProfile({
    id: 'first',
    baseURL: 'https://api.example.com',
    credential: 'deployment:shared',
  });

  const second = buildMockLoopProfile({
    id: 'second',
    baseURL: 'https://api.example.com',
    credential: 'deployment:shared',
  });

  const names = collectHostHeldNames(
    { profiles: { first, second } },
    { resolveCredential: () => null },
  );

  // the shared name, and each profile's own
  expect(names).toHaveLength(3);
});
