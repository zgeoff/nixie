import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildPromptEditTool, promptsOverrideProposedCodec } from '@heynixie/prompts';
import { buildPromptVersion } from '@heynixie/prompts/test-utils';
import { readProposal } from '@heynixie/proposals';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { proposalsProjection } from './proposals-projection';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-proposals-projection-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  onTestFinished(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log = { writer, deploymentKey, projections: [proposalsProjection] };

  const tool = buildPromptEditTool({
    readSource: () =>
      Promise.resolve({
        approvalID: null,
        hash: null,
        pullRequest: null,
        override: undefined,
        persona: undefined,
      }),
    log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: {},
    }),
    checkProposal: () => [],
  });

  return {
    tool,
    readProposedIDs: async (): Promise<readonly string[]> => {
      const found = await readRecords(log, {
        afterSequence: 0,
        kinds: [promptsOverrideProposedCodec.kind],
      });

      return found.map(
        (entry) => promptsOverrideProposedCodec.decode(entry.record.payload).proposalID,
      );
    },
    readProposal: (proposalID: string) => readProposal(writer.db, proposalID),
  };
}

test('it keeps no proposal row for a prompt override that the rules allowed', async () => {
  const ctx = await setupTest();

  await ctx.tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', undefined),
        part: 'safety',
        body: 'Answer with the summary alone.\n',
        reason: 'The summaries ramble past the word target.',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  const [proposalID = ''] = await ctx.readProposedIDs();
  const proposal = await ctx.readProposal(proposalID);

  expect(proposal).toBeNull();
});
