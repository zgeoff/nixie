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

          const profileID =
            isRecord(input) && typeof input['profileID'] === 'string' ? input['profileID'] : '';

          return Promise.resolve(
            answers.get(`${operation}:${profileID}`) ?? { kind: 'done', value: {} },
          );
        },
      });
    },
  };
}

test('it sets each v1 profile, then the roles, as the owner, and lists a profile with no prices', async () => {
  const ctx = setupTest();

  const path = ctx.writeConfig(`
models:
  profiles:
    daily:
      api: anthropic-messages
      base_url: https://models.orchard.test/v1
      credential: deployment:orchard
      model: orchard-large
      effort: high
      context_window: 200000
      prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 }
    quick:
      api: anthropic-messages
      base_url: https://models.orchard.test/v1
      credential: deployment:orchard
      model: orchard-small
      effort: low
      context_window: 50000
  roles:
    conversation: daily
    task: quick
`);

  const report = await ctx.convert(path);

  expect(report).toStrictEqual({
    applied: [
      {
        what: 'models.profiles.daily',
        detail: "on the deployment's model binding; its v1 credential reference was not read",
      },
      {
        what: 'models.profiles.quick',
        detail: "on the deployment's model binding; its v1 credential reference was not read",
      },
      { what: 'models.roles', detail: 'set conversation and task' },
    ],
    pending: [],
    unrepresentable: [
      {
        what: 'models.limits',
        detail:
          "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
      },
      {
        what: 'models.profiles.quick.prices',
        detail:
          'came over with no prices, so v2 prices none of its replies and a task with a dollar limit cannot run on it: set its prices in the app',
      },
    ],
  });

  expect(ctx.acts.map((act) => act.operation)).toStrictEqual([
    'models.set-profile',
    'models.set-profile',
    'models.set-roles',
  ]);
});

test('it lists a profile on another route as unrepresentable, and leaves its role to the fallback', async () => {
  const ctx = setupTest();

  const path = ctx.writeConfig(`
models:
  profiles:
    daily:
      api: anthropic-messages
      base_url: https://models.orchard.test/v1
      credential: deployment:orchard
      model: orchard-large
      effort: high
      context_window: 200000
      prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 }
    elsewhere:
      api: openai-responses
      base_url: https://models.elsewhere.test/v1
      credential: deployment:elsewhere
      model: elsewhere-large
      effort: high
      context_window: 200000
  roles:
    conversation: daily
    task: elsewhere
`);

  ctx.answer('models.set-profile:elsewhere', {
    kind: 'refused',
    detail: "A profile runs only on the deployment's model binding, and its api differs.",
  });

  const report = await ctx.convert(path);

  expect(report).toStrictEqual({
    applied: [
      {
        what: 'models.profiles.daily',
        detail: "on the deployment's model binding; its v1 credential reference was not read",
      },
      { what: 'models.roles', detail: 'set conversation' },
    ],
    pending: [],
    unrepresentable: [
      {
        what: 'models.limits',
        detail:
          "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
      },
      {
        what: 'models.profiles.elsewhere',
        detail: "A profile runs only on the deployment's model binding, and its api differs.",
      },
      {
        what: 'models.roles.task',
        detail: "the profile it names didn't come over, so the role runs on its v2 fallback",
      },
    ],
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
            'no v1 config file was read, so no model profile, role or price came over: set them in the app',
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

test('it lists the images and tool search of an applied profile as not carried over', async () => {
  const ctx = setupTest();

  const path = ctx.writeConfig(`
models:
  profiles:
    daily:
      api: anthropic-messages
      base_url: https://models.orchard.test/v1
      credential: deployment:orchard
      model: orchard-large
      effort: high
      context_window: 200000
      prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 }
      images: { count: 10, bytes: 1000000 }
      tool_search: false
`);

  const report = await ctx.convert(path);

  expect(report?.unrepresentable).toStrictEqual([
    {
      what: 'models.limits',
      detail:
        "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
    },
    {
      what: 'models.profiles.daily.images',
      detail: 'v2 has no per-profile image limits',
    },
    {
      what: 'models.profiles.daily.tool_search',
      detail: 'v2 has no per-profile tool search setting',
    },
  ]);
});

test('it lists v1 gateway pricing as not carried, and each profile it left unpriced', async () => {
  const ctx = setupTest();

  const path = ctx.writeConfig(`
spendStop:
  gateway: orchard-gateway
models:
  profiles:
    daily:
      api: anthropic-messages
      base_url: https://models.orchard.test/v1
      credential: deployment:orchard
      model: orchard-large
      effort: high
      context_window: 200000
  roles:
    conversation: daily
`);

  const report = await ctx.convert(path);

  expect(report?.unrepresentable).toStrictEqual([
    {
      what: 'models.limits',
      detail:
        "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
    },
    {
      what: 'spendStop',
      detail:
        "v2 has no model gateway to price replies, so each reply is priced from its profile's own prices",
    },
    {
      what: 'models.profiles.daily.prices',
      detail:
        'came over with no prices, so v2 prices none of its replies and a task with a dollar limit cannot run on it: set its prices in the app',
    },
  ]);
});

test('it lists a role as pending when the profile it names waits for approval', async () => {
  const ctx = setupTest();

  const path = ctx.writeConfig(`
models:
  profiles:
    daily:
      api: anthropic-messages
      base_url: https://models.orchard.test/v1
      credential: deployment:orchard
      model: orchard-large
      effort: high
      context_window: 200000
      prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 }
  roles:
    conversation: daily
`);

  ctx.answer('models.set-profile:daily', { kind: 'asked', questionShortID: 'q7' });

  const report = await ctx.convert(path);

  expect(report?.pending).toStrictEqual([
    { what: 'models.profiles.daily', detail: 'waits for the owner to approve it' },
    {
      what: 'models.roles.conversation',
      detail:
        'its profile waits for the owner to approve it: choose that profile for the role once it is approved',
    },
  ]);
});

test('it lists only the refusal of a refused profile, not the settings it would have dropped', async () => {
  const ctx = setupTest();

  const path = ctx.writeConfig(`
models:
  profiles:
    elsewhere:
      api: openai-responses
      base_url: https://models.elsewhere.test/v1
      credential: deployment:elsewhere
      model: elsewhere-large
      effort: high
      context_window: 200000
      images: { count: 10, bytes: 1000000 }
      tool_search: false
`);

  ctx.answer('models.set-profile:elsewhere', {
    kind: 'refused',
    detail: "A profile runs only on the deployment's model binding, and its api differs.",
  });

  const report = await ctx.convert(path);

  expect(report?.unrepresentable).toStrictEqual([
    {
      what: 'models.limits',
      detail:
        "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
    },
    {
      what: 'models.profiles.elsewhere',
      detail: "A profile runs only on the deployment's model binding, and its api differs.",
    },
  ]);
});
