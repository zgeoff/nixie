import { expect, onTestFinished, test } from 'bun:test';
import { bodyFieldReaders } from '@heynixie/api';
import { buildTestClient, createDeviceSession, startTestAPI } from '@heynixie/api/test-utils';
import { seedCodeRunProposal } from '../test-utils/seed-code-run-proposal';
import { fillBodyFieldReaders } from './fill-body-field-readers';

function setupTest() {
  onTestFinished(() => {
    bodyFieldReaders.set([]);
  });

  return {
    startCodeAPI: async () => {
      fillBodyFieldReaders({ code: {} });

      const api = await startTestAPI();
      const owner = await createDeviceSession(api.context, 'laptop');

      return { api, client: buildTestClient(api.url, owner.token) };
    },
  };
}

test('it adds the Google reader of card fields when the google section is there', () => {
  setupTest();
  fillBodyFieldReaders({ google: {} });

  expect(bodyFieldReaders.list()).toHaveLength(1);
});

test('it adds the reader of a package install card when the devices section is there', () => {
  setupTest();
  fillBodyFieldReaders({ devices: {} });

  expect(bodyFieldReaders.list()).toHaveLength(1);
});

test('it holds both readers when both sections are there', () => {
  setupTest();
  fillBodyFieldReaders({ google: {}, devices: {} });

  expect(bodyFieldReaders.list()).toHaveLength(2);
});

test('it leaves no reader when both sections are absent', () => {
  setupTest();
  fillBodyFieldReaders({ google: {}, devices: {} });
  fillBodyFieldReaders({});

  expect(bodyFieldReaders.list()).toStrictEqual([]);
});

test('it adds the reader of a mail send card when the mail section is there', () => {
  setupTest();
  fillBodyFieldReaders({ mail: {}, wake_rules: { reply_expiry: 604_800_000 } });

  expect(bodyFieldReaders.list()).toHaveLength(1);
});

test('it adds the reader of a code run card when the code section is there', () => {
  setupTest();
  fillBodyFieldReaders({ code: {} });

  expect(bodyFieldReaders.list()).toHaveLength(1);
});

test('it gives the card of a code.run proposal its sandbox, network, skills and file paths', async () => {
  const ctx = setupTest();

  const code = await ctx.startCodeAPI();
  const card = await seedCodeRunProposal(code.api.context);
  const read = await code.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  expect(read.proposals.map((entry) => entry.body?.code)).toStrictEqual([
    {
      runsIn: 'A new code sandbox from the code image, destroyed after the run',
      network: 'None',
      credentials: 'None',
      skills: ['charts'],
      files: [
        { path: 'orders.csv', source: 'note' },
        { path: 'data/logo.png', source: 'image' },
      ],
    },
  ]);
});

test('it puts no program text and no file ID in the code block of a code.run card', async () => {
  const ctx = setupTest();

  const code = await ctx.startCodeAPI();
  const card = await seedCodeRunProposal(code.api.context);
  const read = await code.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  const block = JSON.stringify(read.proposals.map((entry) => entry.body?.code));

  expect(block).not.toContain('print(');
  expect(block).not.toContain('k3p9m2x7qa');
});

test('it gives the card of any other tool no code block', async () => {
  const ctx = setupTest();

  const code = await ctx.startCodeAPI();
  const card = await seedCodeRunProposal(code.api.context, 'notes.post');
  const read = await code.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  expect(read.proposals.map((entry) => entry.body?.code)).toStrictEqual([undefined]);
});

test('it adds no code block when the config has no code section', async () => {
  const ctx = setupTest();

  const code = await ctx.startCodeAPI();

  fillBodyFieldReaders({});

  const card = await seedCodeRunProposal(code.api.context);
  const read = await code.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  expect(read.proposals.map((entry) => entry.body?.code)).toStrictEqual([undefined]);
});
