import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConversionResult } from '@heynixie/v1-import/extension';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { v1Models } from './v1-models.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-models-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const acts: { operation: string; input: unknown }[] = [];
  const answers: ConversionResult[] = [];

  // The importer never reads v1's store, so the source is empty.
  const v1 = createV1TestSource({ records: [], extraSQL: [] });

  onTestFinished(() => {
    v1.close();
  });

  const source = v1.source;

  return {
    acts,
    writeConfig: (text: string) => {
      const path = join(folder, 'config.yaml');

      writeFileSync(path, text);

      return path;
    },
    missingPath: join(folder, 'missing.yaml'),
    answerNext: (result: ConversionResult) => {
      answers.push(result);
    },
    check: (v1ConfigFile: string | null) => v1Models({ v1ConfigFile }).check(source),
    convert: (v1ConfigFile: string | null) => {
      const importer = v1Models({ v1ConfigFile });

      return importer.convert?.(source, {
        act: (_role, operation, input) => {
          acts.push({ operation, input });

          return Promise.resolve(answers.shift() ?? { kind: 'done', value: {} });
        },
      });
    },
  };
}

test('it chooses the model of each role as the owner, and names each provider to connect', async () => {
  const ctx = setupTest();

  const path = ctx.writeConfig(`
models:
  profiles:
    daily:
      api: anthropic-messages
      base_url: https://api.anthropic.com
      credential: deployment:orchard
      model: claude-haiku-5-5
      effort: high
      context_window: 1000000
    quick:
      api: openai-responses
      base_url: https://api.openai.com/v1
      credential: deployment:orchard
      model: gpt-4.1-mini
      effort: medium
      context_window: 1047576
  roles:
    conversation: daily
    task: quick
`);

  const report = await ctx.convert(path);

  expect({ report, operations: ctx.acts.map((act) => act.operation) }).toStrictEqual({
    report: {
      applied: [
        { what: 'models.roles.conversation', detail: 'on the provider anthropic-key' },
        { what: 'models.roles.task', detail: 'on the provider openai-key' },
      ],
      pending: [
        {
          what: 'models.connect.anthropic-key',
          detail: 'the import brings no key: connect this provider in the app',
        },
        {
          what: 'models.connect.openai-key',
          detail: 'the import brings no key: connect this provider in the app',
        },
      ],
      unrepresentable: [expect.objectContaining({ what: 'models.limits' })],
    },
    operations: ['models.choose', 'models.choose'],
  });
});

test.each([
  {
    name: 'waits for approval',
    result: { kind: 'asked', questionShortID: 'q7' },
    pending: ['models.roles.conversation', 'models.connect.anthropic-key'],
    unrepresentable: ['models.limits', 'spendStop'],
  },
  {
    name: 'is refused',
    result: { kind: 'refused', detail: 'Claude, with an API key offers no claude-haiku-5-5.' },
    pending: [],
    unrepresentable: ['models.limits', 'spendStop', 'models.roles.conversation'],
  },
] as const)('it lists a choice that $name, and v1 gateway pricing as not carried', async (row) => {
  const ctx = setupTest();

  const path = ctx.writeConfig(`
spendStop:
  gateway: orchard-gateway
models:
  profiles:
    daily:
      api: anthropic-messages
      base_url: https://api.anthropic.com
      credential: deployment:orchard
      model: claude-haiku-5-5
      effort: high
      context_window: 1000000
  roles:
    conversation: daily
`);

  ctx.answerNext(row.result);

  const report = await ctx.convert(path);

  expect({
    applied: report?.applied,
    pending: report?.pending.map((item) => item.what),
    unrepresentable: report?.unrepresentable.map((item) => item.what),
  }).toStrictEqual({
    applied: [],
    pending: [...row.pending],
    unrepresentable: [...row.unrepresentable],
  });
});

test('it never passes on a credential reference, environment value or key path', async () => {
  const ctx = setupTest();

  const path = ctx.writeConfig(`
secrets:
  orchard_key: plum-orchard-secret-value
models:
  profiles:
    daily:
      api: anthropic-messages
      base_url: https://api.anthropic.com
      credential: deployment:plum-orchard-reference
      model: claude-haiku-5-5
      effort: high
      context_window: 200000
  roles:
    conversation: daily
`);

  const report = await ctx.convert(path);

  const written = JSON.stringify({ acts: ctx.acts, report });

  expect(written).not.toInclude('plum-orchard');
});

test('it reports that nothing was read when no v1 config file was given, and acts nothing', async () => {
  const ctx = setupTest();

  const report = await ctx.convert(null);

  expect({ report, acts: ctx.acts }).toStrictEqual({
    report: {
      applied: [],
      pending: [],
      unrepresentable: [
        {
          what: 'models',
          detail: 'no v1 config file was read, so no model came over: choose them in the app',
        },
      ],
    },
    acts: [],
  });
});

test('it refuses a v1 config file that is not there', async () => {
  const ctx = setupTest();

  const refusals = await ctx.check(ctx.missingPath);

  expect(refusals).toStrictEqual([
    {
      code: 'v1-config-unreadable',
      detail:
        'the v1 config file is not there: give the path of the config.yaml v1 started with, or leave it out',
    },
  ]);
});

test('it refuses a v1 config file that is not YAML', async () => {
  const ctx = setupTest();
  const path = ctx.writeConfig('models: [unclosed');

  const refusals = await ctx.check(path);

  expect(refusals).toStrictEqual([
    {
      code: 'v1-config-unreadable',
      detail: "the v1 config file isn't YAML v1 could read: give the config.yaml v1 started with",
    },
  ]);
});

test.each([
  {
    name: 'made',
    result: { kind: 'done', value: {} },
    pending: ['models.connect.anthropic-key'],
    unrepresentable: ['models.limits', 'models.profiles.deep.prices'],
  },
  {
    name: 'waiting for approval',
    result: { kind: 'asked', questionShortID: 'q7' },
    pending: [
      'models.profiles.deep.model',
      'models.profiles.deep.prices',
      'models.connect.anthropic-key',
    ],
    unrepresentable: ['models.limits'],
  },
  {
    name: 'refused',
    result: { kind: 'refused', detail: 'This nixie has no provider anthropic-key.' },
    pending: ['models.connect.anthropic-key'],
    unrepresentable: ['models.limits', 'models.profiles.deep.model'],
  },
] as const)(
  'it says that a model needs a price only when the import kept it: $name',
  async (row) => {
    const ctx = setupTest();

    const path = ctx.writeConfig(`
models:
  profiles:
    deep:
      api: anthropic-messages
      base_url: https://api.anthropic.com
      credential: deployment:orchard
      model: thistle-2
      effort: max
      context_window: 1000000
  selectable:
    deep:
      profile: deep
      description: For a plan.
`);

    ctx.answerNext(row.result);

    const report = await ctx.convert(path);

    expect({
      pending: report?.pending.map((item) => item.what),
      unrepresentable: report?.unrepresentable.map((item) => item.what),
    }).toStrictEqual({
      pending: [...row.pending],
      unrepresentable: [...row.unrepresentable],
    });
  },
);
