import { expect, test } from 'bun:test';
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
    'models.allow',
    'models.allow.pictures.openai-key',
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
  expect(rule?.body.implicitEffects).toContain('models.allow.call-summary.claude-plan');
  expect(effects).toContain('models.allow.call-summary.claude-plan');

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
