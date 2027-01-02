import { expect, test } from 'bun:test';
import { isDeepStrictEqual } from 'node:util';
import { buildNixieStarterRules } from '../rules/build-nixie-starter-rules.ts';
import { convertModelRule } from './convert-model-rule.ts';

function setupTest() {
  return [
    'notebook.write',
    'models.choose',
    'models.step',
    'models.allow',
    'models.revoke',
    'models.disconnect',
    'models.connect',
    'models.replace',
    'models.catalogues',
    'calls.allow',
    'mail.connect',
    'images.draw',
  ];
}

test('it grants a former picture connection only the matching provider and use', () => {
  const rule = convertModelRule(
    {
      name: 'painting',
      ruling: 'allow',
      effects: ['images.connect'],
      actors: ['artist'],
      cause: ['threads.thread'],
      checks: [{ arg: 'provider', op: 'eq', value: 'openai' }],
    },
    setupTest(),
  );

  expect(rule).toMatchObject({ body: { actors: ['artist'], cause: ['threads.thread'] } });
  expect(rule?.body.checks).toBeUndefined();

  expect(rule?.body.effects?.toSorted()).toStrictEqual([
    'models.connect',
    'models.connect.openai-key',
    'models.replace',
    'models.replace.pictures.openai-key',
  ]);
});

test('it limits a former disconnect allow to stopping the permission', () => {
  const result = convertModelRule(
    { name: 'stop calls', ruling: 'allow', effects: ['calls.disconnect'] },
    setupTest(),
  );

  expect(result?.body.effects?.toSorted()).toStrictEqual([
    'models.revoke',
    'models.revoke.live-speech.xai',
  ]);
});

test.each(['ask', 'deny'] as const)(
  'it keeps an earlier %s on both removal and revocation from the same caller',
  (ruling) => {
    const result = convertModelRule(
      { name: 'protect audio', ruling, effects: ['recordings.disconnect'], actors: ['desk'] },
      setupTest(),
    );

    expect(result?.body.actors).toStrictEqual(['desk']);

    expect(result?.body.effects?.toSorted()).toStrictEqual([
      'models.disconnect.recordings.gemini',
      'models.revoke.recordings.gemini',
    ]);
  },
);

test('it translates wildcard rules and their exceptions without enabling new uses', () => {
  const rule = convertModelRule(
    {
      name: 'text',
      ruling: 'allow',
      effects: ['models.*'],
      except: [{ effects: ['models.disconnect'], actors: ['guest'] }],
    },
    setupTest(),
  );

  const effects = rule?.body.effects ?? [];

  expect(effects).toContain('models.step');
  expect(effects).toContain('models.choose');
  expect(rule?.review).toBe(true);
  expect(rule?.body.implicitEffects).toContain('models.replace.call-summary.claude-plan');
  expect(effects).not.toContain('models.allow.call-summary.claude-plan');

  expect(
    effects.some(
      (value) =>
        value.includes('pictures') ||
        value.includes('catalogues') ||
        value.includes('disconnect') ||
        value.includes('*'),
    ),
  ).toBe(false);

  expect(rule?.body.except?.[0]?.effects).toContain('models.revoke.conversation.openai-key');
});

test('it moves catalogue rules and leaves unrelated operations and predicates alone', () => {
  const result = convertModelRule(
    {
      name: 'network',
      ruling: 'deny',
      effects: ['images.catalogues', 'notebook.write'],
      actors: ['prober'],
      impact: { destinations: [{ kind: 'host', in: ['one.test'] }] },
    },
    setupTest(),
  );

  expect(result?.body).toMatchObject({
    effects: ['models.catalogues', 'notebook.write'],
    actors: ['prober'],
    impact: { destinations: [{ kind: 'host', in: ['one.test'] }] },
  });
});

test('it withholds an ambiguous allow and retains a denial with the original caller and expiry', () => {
  const fields = {
    name: 'connect',
    effects: ['images.connect'],
    actors: ['desk'],
    expiresAtMs: 9000,
    checks: [{ arg: 'key', op: 'left-out' as const }],
  };

  const allowed = convertModelRule({ ...fields, ruling: 'allow' }, setupTest());
  const denied = convertModelRule({ ...fields, ruling: 'deny' }, setupTest());

  expect(allowed?.review).toBe(true);
  expect(allowed?.body.effects).not.toContain('models.allow');
  expect(denied?.review).toBe(true);
  expect(denied?.body).toMatchObject({ actors: ['desk'], expiresAtMs: 9000 });
  expect(denied?.body.checks).toBeUndefined();
  expect(denied?.body.effects).toContain('models.replace.pictures.gemini');
});

test('it gives a rule for unrelated work no new version', () => {
  expect(
    convertModelRule({ name: 'write', ruling: 'ask', effects: ['notebook.*'] }, setupTest()),
  ).toBeNull();
});

test('it keeps the old everyday rule subject to agent place limits after conversion', () => {
  const original = {
    name: 'allow-everyday-actions',
    ruling: 'allow' as const,
    effects: [
      'notifications.send',
      'calls.disconnect',
      'calls.hang-up',
      'calls.decline',
      'models.choose',
      'models.set-model',
      'models.disconnect',
      'models.keep-copies',
      'images.disconnect',
      'recordings.disconnect',
      'web.disconnect',
      'google.remove-client',
      'google.drive-edit-doc',
      'google.drive-edit-sheet',
      'mail.disconnect',
      'texts.disconnect',
      'mcp.disconnect',
      'coding.disconnect',
      'coding.close',
      'coding.choose',
      'devices.revoke',
      'vault.edit',
      'vault.lock',
      'wallet.mark-not-charged',
      'wallet.mark-paid',
      'rules.end-mandate',
      'screens.switch',
      'screens.remove',
      'conversation.start-fresh',
      'moments.remove-reflection',
    ],
    note: 'An everyday action on your own things never asks.',
  };

  const result = convertModelRule(original, setupTest());

  const starter = buildNixieStarterRules('courtyard.test').find(
    (rule) => rule.name === original.name,
  );

  expect(result?.review).toBe(false);
  expect(isDeepStrictEqual(result?.body, starter)).toBe(true);
});

test.each(['ask', 'deny'] as const)(
  'it keeps a wildcard %s on future tools and providers alongside translated effects',
  (ruling) => {
    for (const pattern of ['*.*', 'models.*', '*.connect']) {
      const result = convertModelRule(
        { name: 'Quiet hour', ruling, effects: [pattern], actors: ['orchard'] },
        setupTest(),
      );

      expect(result?.body.effects).toContain(pattern);
      expect(result?.body.effects).toContain('models.allow.conversation.openai-key');
      expect(result?.body.actors).toStrictEqual(['orchard']);
    }
  },
);

test('it keeps wildcard exceptions on an allow and flags an allow frozen to the old operations', () => {
  const result = convertModelRule(
    {
      name: 'Stay local',
      ruling: 'allow',
      except: [{ effects: ['models.*'] }],
    },
    setupTest(),
  );

  expect(result?.body.except?.[0]?.effects).toContain('models.*');
  expect(result?.body.effects).toContain('notebook.write');
  expect(result?.body.implicitEffects).toContain('notebook.write');
  expect(result?.review).toBe(true);
});

test('it keeps the predicates of an earlier restriction for unrelated and future actions', () => {
  const original = {
    name: 'Hold the work',
    ruling: 'deny' as const,
    actors: ['iris'],
    effects: ['*.*'],
    checks: [{ arg: 'folder', op: 'eq' as const, value: 'indoor' }],
    condition: 'args.folder == "indoor"',
    note: 'Keep the indoor folder private.',
  };

  const result = convertModelRule(original, setupTest());

  expect(result?.extra).toStrictEqual(original);
  expect(result?.body.effects).not.toContain('*.*');
  expect(result?.body.effects).toContain('models.allow.pictures.gemini');
  expect(result?.body.checks).toBeUndefined();
  expect(result?.body.condition).toBeUndefined();
  expect(result?.body.actors).toStrictEqual(['iris']);
  expect(result?.review).toBe(true);
});

test('it never lets a former connect allow enable a use on an existing account', () => {
  for (const effect of [
    'models.connect',
    'images.connect',
    'recordings.connect',
    'calls.connect',
  ]) {
    const result = convertModelRule(
      {
        name: 'Add a key',
        ruling: 'allow',
        effects: [effect],
        impact: { widensAccess: true },
      },
      setupTest(),
    );

    expect(result?.body.effects).toContain('models.connect');
    expect(result?.body.effects).toContain('models.replace');

    expect(
      result?.body.effects?.some(
        (item) => item.startsWith('models.allow') || item === 'calls.allow',
      ),
    ).toBe(false);

    expect(result?.review).toBe(true);
  }
});

test('it withholds new access in the exception to a denial', () => {
  const result = convertModelRule(
    {
      name: 'Look only',
      ruling: 'deny',
      except: [{ effects: ['calls.connect'] }],
    },
    setupTest(),
  );

  expect(result?.body.except?.[0]?.effects).toContain('models.connect.xai');
  expect(result?.body.except?.[0]?.effects).not.toContain('calls.allow');
  expect(result?.review).toBe(true);
});

test.each(['ask', 'deny'] as const)(
  'it carries an actor-wide %s to just the catalogue job that moved',
  (ruling) => {
    const original = {
      name: 'Limit background reading',
      actors: ['system/images', 'crane'],
      ruling,
      impact: { changesData: false },
    };

    const result = convertModelRule(original, setupTest());

    expect(result?.extra).toStrictEqual(original);

    expect(result?.body).toStrictEqual({
      ...original,
      actors: ['system/models'],
      effects: ['models.catalogues'],
    });
  },
);

test('it preserves the catalogue exception when an allow excluded all image worker actions', () => {
  const result = convertModelRule(
    {
      name: 'Local only',
      ruling: 'allow',
      impact: { changesData: false },
      except: [{ actors: ['system/images'] }],
    },
    setupTest(),
  );

  expect(result?.body.except).toStrictEqual([
    { actors: ['system/models'], effects: ['models.catalogues'] },
    { actors: ['system/images'] },
  ]);
});
