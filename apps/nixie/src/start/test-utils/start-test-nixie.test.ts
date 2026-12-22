import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { systemIDs } from '../system-ids.ts';
import { buildShedFeature } from './build-shed-feature.ts';
import { startTestNixie } from './start-test-nixie.ts';
import type { AddToNixie } from './start-test-nixie.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-kit-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  return {
    start: async (add: AddToNixie) => {
      const started = await startTestNixie({
        config: { ...store, zone: 'UTC' },
        deps: {
          clock: systemClock,
          ids: systemIDs,
          onCommitHookError: (error: unknown) => {
            throw error;
          },
        },
        add,
      });

      invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);
      onTestFinished(() => started.nixie.stop());

      return started.nixie;
    },
  };
}

test('it lets you run an added operation whose row names you', async () => {
  const ctx = await setupTest();

  const nixie = await ctx.start(() => ({
    features: [buildShedFeature()],
    rows: { 'shed.open': ['you'] },
  }));

  const opened = await nixie.you.actByName('shed.open', {});

  expect(opened).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: { holds: 'a rake' },
  });
});

test('it keeps from you an added operation whose row names only the conversation', async () => {
  const ctx = await setupTest();

  const nixie = await ctx.start(() => ({
    features: [buildShedFeature()],
    rows: { 'shed.open': ['conversation'] },
  }));

  const opened = await nixie.you.actByName('shed.open', {});

  expect(opened).toStrictEqual({ kind: 'unreachable', operation: 'shed.open' });
});

test('it lets a rule name an added operation, and flags one that nothing installed offers', async () => {
  const ctx = await setupTest();

  const nixie = await ctx.start(() => ({
    features: [buildShedFeature()],
    rows: { 'shed.open': ['you'] },
  }));

  await nixie.you.act('rules.change', {
    kind: 'write',
    body: { name: 'open the shed', ruling: 'allow', effects: ['shed.open'] },
  });

  await nixie.you.act('rules.change', {
    kind: 'write',
    body: { name: 'burn the shed', ruling: 'deny', effects: ['shed.burn'] },
  });

  const listed = await nixie.you.act('rules.list', {});

  invariant(listed.kind === 'done', `the rule list ended ${listed.kind}`);

  const issues = Object.fromEntries(
    listed.value
      .filter((rule) => rule.body?.name.endsWith('the shed') === true)
      .map((rule) => [rule.body?.name, rule.issues] as const),
  );

  expect(issues).toStrictEqual({
    'open the shed': [],
    'burn the shed': [expect.stringContaining('shed.burn')],
  });
});
