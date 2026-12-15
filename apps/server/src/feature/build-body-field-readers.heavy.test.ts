import { expect, test } from 'bun:test';
import { buildTestClient, createDeviceSession, startTestAPI } from '@heynixie/api/test-utils';
import type { FeatureID } from '@heynixie/contract';
import { readPackageBodyFields } from '@heynixie/devices';
import { readWalletBodyFields } from '@heynixie/wallet';
import { seedActionProposal } from '../test-utils/seed-action-proposal';
import { buildBodyFieldReaders } from './build-body-field-readers';
import { collectProviders } from './collect-providers';
import { serverProviders } from './server-providers';

function setupTest() {
  return {
    startAPI: async (features: readonly FeatureID[] = [], replyExpiryMs = 604_800_000) => {
      const api = await startTestAPI(undefined, {
        extend: () => ({
          bodyFieldReaders: buildBodyFieldReaders(collectProviders(features), replyExpiryMs),
        }),
      });

      const owner = await createDeviceSession(api.context, 'laptop');

      return { api, client: buildTestClient(api.url, owner.token) };
    },
  };
}

test('it places another provider’s reader after existing readers', () => {
  const catalogue = {
    ...serverProviders,
    search: { buildBodyFieldReader: () => readPackageBodyFields },
  };

  const providers = collectProviders(['search', 'wallet'], catalogue);
  const readers = buildBodyFieldReaders(providers, 3_600_000);

  expect(readers).toStrictEqual([
    expect.any(Function),
    readWalletBodyFields,
    readPackageBodyFields,
  ]);
});

test('it shows each API its own mail approval fields across interleaved reads', async () => {
  const ctx = setupTest();

  const enabled = await ctx.startAPI(['mail'], 3_600_000);
  const disabled = await ctx.startAPI();

  const input = { to: ['desk@example.test'], subject: 'Inventory', text: 'How many pallets?' };

  const first = await seedActionProposal(enabled.api.context, {
    tool: 'mail.send',
    effects: ['send'],
    input,
  });

  const second = await seedActionProposal(disabled.api.context, {
    tool: 'mail.send',
    effects: ['send'],
    input,
  });

  const results = await Promise.all([
    enabled.client.approvals.readProposals({ proposalIDs: [first.shortID] }),
    disabled.client.approvals.readProposals({ proposalIDs: [second.shortID] }),
    enabled.client.approvals.readProposals({ proposalIDs: [first.shortID] }),
  ]);

  expect(results.map((result) => result.proposals[0]?.body?.fields?.['replyWake'])).toStrictEqual([
    '1h, the default',
    undefined,
    '1h, the default',
  ]);
});

test.each([
  { features: ['google'], count: 2 },
  { features: ['devices'], count: 2 },
  { features: ['devices', 'google'], count: 3 },
  { features: [], count: 1 },
  { features: ['mail'], count: 2 },
  { features: ['wallet'], count: 2 },
] as const)('it supplies $count readers for $features', (row) => {
  expect(buildBodyFieldReaders(collectProviders(row.features), 604_800_000)).toHaveLength(
    row.count,
  );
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
