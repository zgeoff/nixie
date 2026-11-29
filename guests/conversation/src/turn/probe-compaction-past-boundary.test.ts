import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionPoint } from '@heynixie/wire';
import { probeCompactionPastBoundary } from './probe-compaction-past-boundary';

async function setupTest() {
  const point: SessionPoint = {
    harness: 'agent-sdk',
    sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
    messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
  };

  const configDir = await mkdtemp(join(tmpdir(), 'nixie-compaction-'));

  onTestFinished(() => rm(configDir, { recursive: true, force: true }));

  const projectDir = join(configDir, 'projects', '-home-nixie-conversation');

  await mkdir(projectDir, { recursive: true });

  return {
    configDir,
    point,
    writeTranscript: (entries: readonly object[]) =>
      writeFile(
        join(projectDir, `${point.sessionID}.jsonl`),
        `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`,
      ),
  };
}

test('#probeCompactionPastBoundary is true for a compact_boundary entry after the boundary', async () => {
  const ctx = await setupTest();

  await ctx.writeTranscript([
    { type: 'user', uuid: 'a' },
    { type: 'assistant', uuid: ctx.point.messageID },
    { type: 'user', uuid: 'c' },
    { type: 'system', subtype: 'compact_boundary', uuid: 'd' },
  ]);

  const isCompacted = await probeCompactionPastBoundary(ctx.configDir, ctx.point);

  expect(isCompacted).toBe(true);
});

test('#probeCompactionPastBoundary is false for a compaction before the boundary', async () => {
  const ctx = await setupTest();

  await ctx.writeTranscript([
    { type: 'system', subtype: 'compact_boundary', uuid: 'a' },
    { type: 'assistant', uuid: ctx.point.messageID },
    { type: 'user', uuid: 'c' },
  ]);

  const isCompacted = await probeCompactionPastBoundary(ctx.configDir, ctx.point);

  expect(isCompacted).toBe(false);
});

test('#probeCompactionPastBoundary is false for a session with no transcript', async () => {
  const ctx = await setupTest();
  const isCompacted = await probeCompactionPastBoundary(ctx.configDir, ctx.point);

  expect(isCompacted).toBe(false);
});
