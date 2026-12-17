import { expect, onTestFinished, test } from 'bun:test';
import { bodyFieldReaders } from '@heynixie/api';
import { buildTestClient, createDeviceSession, startTestAPI } from '@heynixie/api/test-utils';
import { seedActionProposal } from '../test-utils/seed-action-proposal';
import { fillBodyFieldReaders } from './fill-body-field-readers';

function setupTest() {
  onTestFinished(() => {
    bodyFieldReaders.set([]);
  });

  return {
    startAPI: async () => {
      fillBodyFieldReaders({});

      const api = await startTestAPI();
      const owner = await createDeviceSession(api.context, 'laptop');

      return { api, client: buildTestClient(api.url, owner.token) };
    },
  };
}

test('it adds the Google reader of card fields when the google section is there', () => {
  setupTest();
  fillBodyFieldReaders({ google: {} });

  expect(bodyFieldReaders.list()).toHaveLength(3);
});

test('it adds the reader of a package install card when the devices section is there', () => {
  setupTest();
  fillBodyFieldReaders({ devices: {} });

  expect(bodyFieldReaders.list()).toHaveLength(3);
});

test('it holds both readers beside the code and browser readers when both sections are there', () => {
  setupTest();
  fillBodyFieldReaders({ google: {}, devices: {} });

  expect(bodyFieldReaders.list()).toHaveLength(4);
});

test('it keeps the code and browser readers when every section is absent', () => {
  setupTest();
  fillBodyFieldReaders({ google: {}, devices: {} });
  fillBodyFieldReaders({});

  expect(bodyFieldReaders.list()).toHaveLength(2);
});

test('it adds the reader of a mail send card when the mail section is there', () => {
  setupTest();
  fillBodyFieldReaders({ mail: {}, wake_rules: { reply_expiry: 604_800_000 } });

  expect(bodyFieldReaders.list()).toHaveLength(3);
});

test('it shows the browser action and one-time choice even if the computer is off', async () => {
  const ctx = setupTest();

  const api = await ctx.startAPI();

  const card = await seedActionProposal(api.api.context, {
    tool: 'computer.browser_fill',
    effects: ['send'],
    input: { tab: 't1', element: 'E2', submit: true, value: 'Sculpture' },
    destinations: ['studio.test'],
  });

  const read = await api.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  expect(read.proposals.map((entry) => entry.body)).toStrictEqual([
    {
      sentence: 'Fill in a field and submit the form on studio.test.',
      approveLabel: 'Allow once',
      fields: { Text: 'Sculpture', Target: 'Control E2 in tab t1' },
      place: { words: 'studio.test', hash: expect.any(String) },
      ruleSentence: null,
    },
  ]);
});

test('it drops the mail card reader when only the wake rules remain', () => {
  setupTest();
  fillBodyFieldReaders({ mail: {}, wake_rules: { reply_expiry: 604_800_000 } });
  fillBodyFieldReaders({ wake_rules: { reply_expiry: 604_800_000 } });

  expect(bodyFieldReaders.list()).toHaveLength(1);
});

test('it gives the card of a code.run proposal its sandbox, network, skills and file paths from every source', async () => {
  const ctx = setupTest();

  const api = await ctx.startAPI();

  const card = await seedActionProposal(api.api.context, {
    tool: 'code.run',
    effects: ['code_run'],
    input: {
      language: 'python',
      program: 'print(1)',
      files: [
        { path: 'a.csv', file: 'f1' },
        { path: 'b.md', note: 'k3p9m2x7qa' },
        { path: 'c.png', image: 'm4x8q2k7pa' },
        { path: 'd.txt', page: 'p7' },
      ],
      skills: ['charts'],
    },
  });

  const read = await api.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  expect(read.proposals.map((entry) => entry.body?.code)).toStrictEqual([
    {
      runsIn: 'a new code sandbox from the code image that nixie destroys when the call returns',
      network: 'none',
      credentials: 'none',
      skillsAccess: 'read-only',
      skills: ['charts'],
      files: [
        { path: 'a.csv', source: 'file' },
        { path: 'b.md', source: 'note' },
        { path: 'c.png', source: 'image' },
        { path: 'd.txt', source: 'page' },
      ],
    },
  ]);
});

test('it keeps the program text and the file arguments out of every field of a code.run card', async () => {
  const ctx = setupTest();

  const api = await ctx.startAPI();

  const card = await seedActionProposal(api.api.context, {
    tool: 'code.run',
    effects: ['code_run'],
    input: {
      language: 'python',
      program: 'secret = "hunter2"',
      files: [{ path: 'orders.csv', note: 'k3p9m2x7qa' }],
      skills: ['charts'],
    },
  });

  const read = await api.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  expect(read.proposals.map((entry) => entry.body?.fields)).toStrictEqual([{ language: 'python' }]);
});

test('it keeps the program text out of a code.run card whose input the runtime refuses', async () => {
  const ctx = setupTest();

  const api = await ctx.startAPI();

  const card = await seedActionProposal(api.api.context, {
    tool: 'code.run',
    effects: ['code_run'],
    input: { language: 'cobol', program: 'secret = "hunter2"' },
  });

  const read = await api.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  expect(read.proposals.map((entry) => [entry.body?.fields, entry.body?.code])).toStrictEqual([
    [{ language: 'cobol' }, undefined],
  ]);
});

test('it shows the input path under out/ on a code.run card, which the tool schema accepts', async () => {
  const ctx = setupTest();

  const api = await ctx.startAPI();

  const card = await seedActionProposal(api.api.context, {
    tool: 'code.run',
    effects: ['code_run'],
    input: {
      language: 'python',
      program: 'print(1)',
      files: [{ path: 'out/report.csv', file: 'f1' }],
    },
  });

  const read = await api.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  expect(read.proposals.map((entry) => entry.body?.code?.files)).toStrictEqual([
    [{ path: 'out/report.csv', source: 'file' }],
  ]);
});

test('it gives the card of any other tool no code block and its fields', async () => {
  const ctx = setupTest();

  const api = await ctx.startAPI();

  const card = await seedActionProposal(api.api.context, {
    tool: 'notes.post',
    effects: ['send'],
    input: { program: 'x', text: 'Boats are in.' },
  });

  const read = await api.client.approvals.readProposals({ proposalIDs: [card.shortID] });

  expect(read.proposals.map((entry) => [entry.body?.code, entry.body?.fields])).toStrictEqual([
    [undefined, { program: 'x', text: 'Boats are in.' }],
  ]);
});
