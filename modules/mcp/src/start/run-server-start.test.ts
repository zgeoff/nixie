import { expect, test } from 'bun:test';
import { readOpenProposals } from '@heynixie/proposals';
import { readServerRows } from '../rows/read-server-rows';
import { buildServerFacts } from '../test-utils/build-server-facts';
import { seedTrustedServerProposal } from '../test-utils/seed-trusted-server-proposal';
import { startTestMcp } from '../test-utils/start-test-mcp';
import { runServerStart } from './run-server-start';

async function setupTest() {
  const mcp = await startTestMcp();

  const forgotten: string[] = [];

  return {
    mcp,
    forgotten,
    start: (config: Parameters<typeof runServerStart>[1]['config']) =>
      runServerStart(mcp.context, {
        config,
        removeCredentials: (ids) => {
          forgotten.push(...ids);

          return Promise.resolve();
        },
      }),
    readServer: async (serverID: string) => {
      const rows = await readServerRows(mcp.log.writer.db);

      return rows.find((row) => row.server_id === serverID) ?? null;
    },
    readOpen: () => readOpenProposals(mcp.log.writer.db, mcp.context.now()),
  };
}

test('it applies a widened server at once and makes no proposal, however often the server starts', async () => {
  const ctx = await setupTest();

  const widened = buildServerFacts({ scope: 'read write admin' });

  await ctx.mcp.addServer('tracker', buildServerFacts());
  await ctx.start({ tracker: widened });
  await ctx.start({ tracker: widened });

  const server = await ctx.readServer('tracker');
  const open = await ctx.readOpen();

  expect([server?.state, server?.scope, open]).toStrictEqual(['added', 'read write admin', []]);
});

test('it applies a server that the config adds at once, with new credentials', async () => {
  const ctx = await setupTest();

  await ctx.start({ tracker: buildServerFacts() });

  const server = await ctx.readServer('tracker');
  const open = await ctx.readOpen();

  expect([
    server?.state,
    server?.proposal_id,
    server?.client_credential_id === null,
    open,
  ]).toStrictEqual(['added', null, false, []]);
});

test('it applies the entry of a server that a proposal of an earlier release holds, and closes the proposal', async () => {
  const ctx = await setupTest();

  const proposalID = await seedTrustedServerProposal(
    ctx.mcp.context,
    'tracker',
    buildServerFacts(),
  );

  await ctx.start({ tracker: buildServerFacts() });

  const server = await ctx.readServer('tracker');
  const open = await ctx.readOpen();

  expect([server?.state, server?.proposal_id, open.map((proposal) => proposal.id)]).toStrictEqual([
    'added',
    null,
    [],
  ]);

  expect(proposalID).toStrictEqual(expect.any(String));
});

test('it applies a narrowed server at once with no proposal', async () => {
  const ctx = await setupTest();

  const narrowed = buildServerFacts({ scope: 'read' });

  await ctx.mcp.addServer('tracker', buildServerFacts());
  await ctx.start({ tracker: narrowed });

  const server = await ctx.readServer('tracker');
  const open = await ctx.readOpen();

  expect([server?.state, server?.scope, open.length]).toStrictEqual(['added', 'read', 0]);
});

test('it forgets the grant of a server whose entry dropped a scope, so you sign in again with fewer', async () => {
  const ctx = await setupTest();

  await ctx.mcp.addServer('tracker', buildServerFacts());

  const before = await ctx.readServer('tracker');

  await ctx.start({ tracker: buildServerFacts({ scope: 'read' }) });

  const after = await ctx.readServer('tracker');

  expect([
    ctx.forgotten,
    after?.grant_credential_id === before?.grant_credential_id,
    after?.client_credential_id === before?.client_credential_id,
  ]).toStrictEqual([[before?.grant_credential_id ?? ''], false, true]);
});

test('it keeps the grant of a server whose entry only narrowed its range', async () => {
  const ctx = await setupTest();

  await ctx.mcp.addServer('tracker', buildServerFacts({ privateRange: '10.0.0.0/16' }));
  await ctx.start({ tracker: buildServerFacts({ privateRange: '10.0.1.0/24' }) });

  expect(ctx.forgotten).toStrictEqual([]);
});
