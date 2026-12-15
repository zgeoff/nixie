import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Execute, Run } from '@heynixie/core';
import { z } from 'zod';
import { makeListen } from './make-listen.ts';
import { makeInitOnlyQuery } from './test-utils/make-init-only-query.ts';

async function setupTest() {
  const workDir = await mkdtemp(join(tmpdir(), 'harness-sdk-probe-'));

  onTestFinished(() => rm(workDir, { recursive: true, force: true }));

  const execute: Execute = Object.assign(
    (): Promise<Run> => Promise.resolve({ kind: 'done', steps: [], result: null }),
    { index: [{ feature: 'garden', summary: 'List garden beds', operations: ['list'] }] },
  );

  const path = z.object({ PATH: z.string() }).parse(process.env).PATH;
  const listen = makeListen(makeInitOnlyQuery(), { workDir, oauthToken: undefined, path });

  return { execute, listen };
}

test('it starts Claude Code with execute as the only tool, Haiku 5.5, no API key and no plugins', async () => {
  const ctx = await setupTest();
  const session = await ctx.listen(ctx.execute, new AbortController().signal);

  onTestFinished(() => session.close());

  const record = await session.ask('Which garden beds do I have?');

  expect(record).toStrictEqual({
    outcome: 'failed',
    reason: 'the turn was stopped',
    model: 'claude-haiku-5-5',
    tools: ['mcp__nixie__execute'],
    calls: [],
    reply: '',
    evidence: {
      requestedModel: 'claude-haiku-5-5',
      initModel: 'claude-haiku-5-5',
      apiKeySource: 'none',
      visibleTools: ['mcp__nixie__execute'],
      mcpServers: [{ name: 'nixie', status: 'connected' }],
      skills: ['doctor'],
      plugins: [],
      toolUses: [],
      responseModels: [],
      usageModels: [],
      denied: [],
    },
  });
});
