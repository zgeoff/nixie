import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConversionResult } from '@heynixie/v1-import/extension';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { isRecord } from '@zgeoff/std';
import { v1Models } from './v1-models.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-models-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const acts: { operation: string; input: unknown }[] = [];

  const answers = new Map<string, ConversionResult>();

  // The importer never reads v1's store, so the source is empty.
  const v1 = createV1TestSource({ records: [], extraSQL: [] });

  onTestFinished(() => {
    v1.close();
  });

  const source = v1.source;

  return {
    acts,

    // Two roles on two providers, and a profile that nothing runs on.
    config: `
models:
  profiles:
    daily:
      api: anthropic-messages
      base_url: https://api.anthropic.com
      credential: deployment:orchard
      model: orchard-large
      effort: high
      context_window: 200000
      tool_search: false
    quick:
      api: anthropic-messages
      base_url: https://openrouter.ai/api
      credential: deployment:orchard
      model: orchard-small
      effort: low
      context_window: 50000
    spare:
      api: openai-responses
      base_url: https://api.openai.com/v1
      credential: deployment:orchard
      model: orchard-spare
      effort: low
      context_window: 50000
  roles:
    conversation: daily
    task: quick
`,
    writeConfig: (text: string) => {
      const path = join(folder, 'config.yaml');

      writeFileSync(path, text);

      return path;
    },
    missingPath: join(folder, 'missing.yaml'),
    answer: (key: string, result: ConversionResult) => answers.set(key, result),
    check: (v1ConfigFile: string | null) => v1Models({ v1ConfigFile }).check(source),
    convert: (v1ConfigFile: string | null) => {
      const importer = v1Models({ v1ConfigFile });

      return importer.convert?.(source, {
        act: (_role, operation, input) => {
          acts.push({ operation, input });

          const role = isRecord(input) ? Object.keys(input).join(',') : '';

          return Promise.resolve(
            answers.get(`${operation}:${role}`) ?? { kind: 'done', value: {} },
          );
        },
      });
    },
  };
}

test('it chooses the model of each role, and lists what stays behind', async () => {
  const ctx = setupTest();

  const report = await ctx.convert(ctx.writeConfig(ctx.config));

  expect({ report, acts: ctx.acts }).toStrictEqual({
    report: {
      applied: [
        {
          what: 'models.roles.conversation',
          detail: 'on anthropic-key. No key came over, so connect it in the app',
        },
        {
          what: 'models.roles.task',
          detail: 'on openrouter. No key came over, so connect it in the app',
        },
      ],
      pending: [],
      unrepresentable: [
        expect.objectContaining({ what: 'models.limits' }),
        {
          what: 'models.profiles.daily.tool_search',
          detail: 'v2 has no tool search setting for each model',
        },
        {
          what: 'models.profiles.spare',
          detail: 'nothing ran on it, and v2 keeps no profile that nothing runs on',
        },
      ],
    },
    acts: [
      {
        operation: 'models.choose',
        input: {
          conversation: { provider: 'anthropic-key', model: 'orchard-large', effort: 'high' },
        },
      },
      {
        operation: 'models.choose',
        input: { task: { provider: 'openrouter', model: 'orchard-small', effort: 'low' } },
      },
    ],
  });
});

test('it lists a role whose model v2 refuses, and one that waits for approval', async () => {
  const ctx = setupTest();

  ctx.answer('models.choose:conversation', { kind: 'refused', detail: 'It offers no such model.' });
  ctx.answer('models.choose:task', { kind: 'asked', questionShortID: 'q7' });

  const report = await ctx.convert(ctx.writeConfig(ctx.config));

  expect(report?.unrepresentable).toContainEqual({
    what: 'models.roles.conversation',
    detail: 'It offers no such model.',
  });

  expect(report?.pending).toStrictEqual([
    { what: 'models.roles.task', detail: 'waits for the owner to approve it' },
  ]);
});

test('it says that a role whose profile stayed behind needs a model', async () => {
  const ctx = setupTest();

  const report = await ctx.convert(
    ctx.writeConfig(ctx.config.replace('https://openrouter.ai/api', 'https://models.orchard.test')),
  );

  expect(report?.unrepresentable).toContainEqual({
    what: 'models.roles.task',
    detail: "the profile it names didn't come over, so choose its model in the app",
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
      base_url: https://models.orchard.test/v1
      credential: deployment:plum-orchard-reference
      model: orchard-large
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
          detail:
            'no v1 config file was read, so no model choice came over: choose the models in the app',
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

test('it lists the pricing of the v1 gateway as not carried', async () => {
  const ctx = setupTest();

  const report = await ctx.convert(
    ctx.writeConfig(`spendStop:\n  gateway: orchard-gateway\n${ctx.config}`),
  );

  expect(report?.unrepresentable).toContainEqual({
    what: 'spendStop',
    detail:
      "v2 has no model gateway to price replies, so each reply is priced from nixie's own list of models",
  });
});
