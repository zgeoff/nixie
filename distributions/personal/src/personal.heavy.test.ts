import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assemble } from '@heynixie/core';
import { evaluate } from '@heynixie/evaluator';
import { fakeClock, fixedPolicy, openMemoryStore } from '@heynixie/fixtures';
import { makeClaudeListen } from '@heynixie/harness-sdk';
import { reminder } from '@heynixie/reminders';
import { z } from 'zod';
import { personal } from './personal.ts';

// One live Haiku turn on the owner's Claude plan. It runs only when the plan token, injected by
// `op run`, and a path for the scrubbed evidence are both set.
const live = z
  .object({ NIXIE_TRIAL_PLAN_TOKEN: z.string().min(1), NIXIE_TRIAL_EVIDENCE: z.string().min(1) })
  .safeParse(process.env);

async function setupTest() {
  const env = z
    .object({
      NIXIE_TRIAL_PLAN_TOKEN: z.string(),
      NIXIE_TRIAL_EVIDENCE: z.string(),
      PATH: z.string(),
    })
    .parse(process.env);

  const workDir = await mkdtemp(join(tmpdir(), 'personal-live-'));

  onTestFinished(() => rm(workDir, { recursive: true, force: true }));

  const store = await openMemoryStore();

  onTestFinished(() => store.close());

  await store
    .space('notes')
    .put({ id: 'note-orchard', title: 'Prune the pear trees', tag: 'orchard' });

  await store
    .space('notes')
    .put({ id: 'note-kitchen', title: 'Descale the kettle', tag: 'kitchen' });

  const app = assemble({
    policy: fixedPolicy({ 'notebook.search': 'allow', 'reminders.set': 'allow' }),
    features: [personal({ store, clock: fakeClock('2030-04-01T08:00:00Z') })],
    evaluate,
  });

  const caller = app.forActor({ id: 'owner-live', role: 'owner' });

  const listen = makeClaudeListen({
    workDir,
    oauthToken: env.NIXIE_TRIAL_PLAN_TOKEN,
    path: env.PATH,
  });

  const session = await listen(caller.execute, new AbortController().signal);

  onTestFinished(() => session.close());

  return {
    session,
    readReminders: () => store.space('reminders').list(reminder),
    readActivity: () => app.owner.activity(),
    limits: app.limits,
    token: env.NIXIE_TRIAL_PLAN_TOKEN,
    writeEvidence: (evidence: unknown) =>
      writeFile(env.NIXIE_TRIAL_EVIDENCE, `${JSON.stringify(evidence, null, 2)}\n`),
  };
}

test.skipIf(!live.success)(
  'it schedules a reminder for the orchard note in one live Haiku turn through execute alone',
  async () => {
    const ctx = await setupTest();

    const record = await ctx.session.ask(
      'Set a reminder for 09:00 UTC on 8 April 2030 about my orchard note.',
    );

    const reminders = await ctx.readReminders();

    expect(JSON.stringify(record).includes(ctx.token)).toBe(false);

    await ctx.writeEvidence({
      record,
      reminders,
      activity: ctx.readActivity(),
      limits: ctx.limits,
    });

    expect({
      outcome: record.outcome,
      model: record.model,
      tools: record.tools,
      apiKeySource: record.evidence.apiKeySource,
      usageModels: record.evidence.usageModels,
    }).toStrictEqual({
      outcome: 'replied',
      model: 'claude-haiku-5-5',
      tools: ['mcp__nixie__execute'],
      apiKeySource: 'none',
      usageModels: ['claude-haiku-5-5'],
    });

    expect(
      reminders.map((saved) => ({ text: saved.text, atMs: Date.parse(saved.at) })),
    ).toStrictEqual([{ text: 'Prune the pear trees', atMs: Date.parse('2030-04-08T09:00:00Z') }]);
  },
  60_000,
);
