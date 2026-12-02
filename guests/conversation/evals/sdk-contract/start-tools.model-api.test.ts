import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildContractEnv,
  isContractRunEnabled,
  runStartToolsProbe,
  startToolNames,
} from '@heynixie/conversation/sdk-contract';
import { z } from 'zod';

// Each probe calls the model on the subscription, so only a contract run enables it. Bun 1.4.2's
// skipIf takes a boolean and has no in-body skip.
const isContractRun = isContractRunEnabled(process.env);

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-contract-start-tools-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  // the tools as the conversation lists them, which a server test keeps true
  const listed: unknown = await Bun.file(join(import.meta.dir, 'start-tools.snapshot.json')).json();

  return {
    target: { directory, env: buildContractEnv(process.env, directory) },
    listed: z.array(z.unknown()).parse(listed),
  };
}

test.skipIf(!isContractRun)(
  'it lists both task_start and coding_start in the tool list that the SDK reports at init, from the conversation tool list',
  async () => {
    const ctx = await setupTest();
    const probe = await runStartToolsProbe(ctx.target, ctx.listed);

    expect(probe.tools).toIncludeAllMembers([...startToolNames]);
  },
  60_000,
);
