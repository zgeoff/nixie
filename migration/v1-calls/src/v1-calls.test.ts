import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConversionResult } from '@heynixie/v1-import/extension';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1DoNotDisturbSQL } from './test-utils/build-v1-do-not-disturb-sql.ts';
import { v1Calls } from './v1-calls.ts';

interface V1Files {
  readonly isOn?: number;
  readonly config?: string;
  readonly voice?: string;
  readonly lines?: string;
}

function setupTest(files: V1Files) {
  const acts: { role: string; operation: string; input: unknown }[] = [];
  const folder = mkdtempSync(join(tmpdir(), 'nixie-v1-calls-'));

  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1DoNotDisturbSQL(files.isOn ?? null),
  });

  onTestFinished(() => {
    v1.close();

    rmSync(folder, { recursive: true, force: true });
  });

  const v1ConfigFile = join(folder, 'config.yaml');

  mkdirSync(join(folder, 'voice'));
  writeFileSync(v1ConfigFile, files.config ?? 'models: {}\n');
  writeFileSync(join(folder, 'voice', 'voice.yaml'), files.voice ?? '');
  writeFileSync(join(folder, 'voice', 'lines.yaml'), files.lines ?? '');

  const importer = v1Calls({ v1ConfigFile, definitionsDir: folder });

  return {
    acts,
    check: () => importer.check(v1.source),
    convert: (answer?: ConversionResult) =>
      importer.convert?.(v1.source, {
        act: (role, operation, input) => {
          acts.push({ role, operation, input });

          return Promise.resolve(answer ?? { kind: 'done', value: null });
        },
      }),
  };
}

test('it sets calls as v1 had them, asks for the key again, and names the line that it leaves out', async () => {
  const ctx = setupTest({
    isOn: 1,
    config: `voice:\n  provider: grok-voice\n  ring_seconds: 30\n  ring_in_quiet_hours: true\n  rings_per_hour: 2\n`,
    voice: 'provider: grok-voice\nmodel: speaker-2\nvoice: luna\nprice_per_minute: 0.05\n',
    lines: 'reconnect: I am back.\nbudget: That is all for today.\n',
  });

  const report = await ctx.convert();

  expect({
    inputs: ctx.acts.map((act) => act.input),
    pending: report?.pending,
    left: report?.unrepresentable,
    accounted: report?.accounted,
  }).toStrictEqual({
    inputs: [
      { doNotDisturb: true },
      { ringSeconds: 30 },
      { ringsInQuietHours: true },
      { ringsPerHour: 2 },
      { voice: 'luna' },
      { model: 'speaker-2', dollarsPerMinute: 0.05 },
      { reconnectLine: 'I am back.' },
    ],
    pending: [
      {
        what: 'calls.connect',
        detail: 'the import brings no key: connect the speech service on the Calls page',
      },
    ],
    left: [
      { what: 'voice/lines.yaml.budget', detail: 'left out, because no cost ends a call in v2' },
    ],
    accounted: {
      call_do_not_disturb: {
        kind: 'rows',
        imported: 1,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
    },
  });
});

test('it leaves the voice files of a v1 with calls off', async () => {
  const ctx = setupTest({ voice: 'voice: luna\n', lines: 'reconnect: I am back.\n' });

  const report = await ctx.convert();

  expect({ acts: ctx.acts, pending: report?.pending }).toStrictEqual({ acts: [], pending: [] });
});

test('it brings no price that v1 did not charge, such as one with no voice beside it', async () => {
  const ctx = setupTest({
    config: 'voice:\n  provider: grok-voice\n',
    voice: 'provider: grok-voice\nmodel: speaker-2\nprice_per_minute: 0.05\n',
  });

  await ctx.convert();

  expect(ctx.acts).toStrictEqual([
    { role: 'owner', operation: 'calls.change', input: { model: 'speaker-2' } },
  ]);
});

test('it names each file that it cannot read, and each setting that calls refuse', async () => {
  const ctx = setupTest({
    isOn: 0,
    config: 'voice:\n  provider: grok-voice\n',
    voice: 'voice: [luna]\n',
    lines: 'reconnect: "I am back.\n',
  });

  const report = await ctx.convert({ kind: 'refused', detail: 'not now' });

  const detail = "the import can't read it: set the voice and its lines in the app";

  expect({ applied: report?.applied, left: report?.unrepresentable }).toStrictEqual({
    applied: [],
    left: [
      { what: 'voice/voice.yaml', detail },
      { what: 'voice/lines.yaml', detail },
      { what: 'do not disturb', detail: 'not now' },
    ],
  });
});

test.each([
  ['a voice file with a setting v1 had no use for', { voice: 'voice: luna\nspeed: 2\n' }],
  ['a voice file with a price v1 refused', { voice: 'voice: luna\nprice_per_minute: 1001\n' }],
  ['a file of lines with one that is empty', { lines: 'reconnect: I am back.\nbudget: ""\n' }],
])('it brings nothing of %s, as v1 used none of it', async (_name, files) => {
  const ctx = setupTest({ config: 'voice:\n  provider: grok-voice\n', ...files });

  const report = await ctx.convert();

  expect({ acts: ctx.acts, left: report?.unrepresentable }).toStrictEqual({
    acts: [],
    left: [
      {
        what: expect.stringMatching(/^voice\/(?:voice|lines)\.yaml$/u),
        detail: "the import can't read it: set the voice and its lines in the app",
      },
    ],
  });
});

test('it refuses a switch that is neither on nor off', async () => {
  const ctx = setupTest({ isOn: 7 });

  const refusals = await ctx.check();

  expect(refusals.map((refusal) => refusal.code)).toStrictEqual(['v1-do-not-disturb-unreadable']);
});
