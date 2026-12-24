import { expect, test } from 'bun:test';
import { collectModelsConversion } from './collect-models-conversion.ts';

function setupTest() {
  return {
    limits: {
      what: 'models.limits',
      detail:
        "v1's day and month turn limits, unanswered request limit and model calls per turn, written or default, don't come over: v2 has no setting for them. Its task run limits convert through the tasks importer",
    },
    daily: {
      api: 'anthropic-messages',
      base_url: 'https://api.anthropic.com',
      model: 'orchard-large',
      effort: 'high',
    },
    quick: {
      api: 'openai-responses',
      base_url: 'https://api.openai.com/v1',
      model: 'orchard-small',
      effort: 'low',
    },
  };
}

test('it turns the roles, each selectable model and a profile that nothing names into choices', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: ctx.daily, quick: ctx.quick, spare: ctx.quick },
    roles: { conversation: 'daily', task: 'quick' },
    selectable: { deep: { profile: 'daily', description: 'The deep model' } },
  });

  const large = { provider: 'anthropic-key', model: 'orchard-large', effort: 'high' };
  const small = { provider: 'openai-key', model: 'orchard-small', effort: 'low' };

  expect(conversion).toStrictEqual({
    changes: [
      {
        what: 'models.roles.conversation',
        input: { conversation: large },
        provider: 'anthropic-key',
      },
      { what: 'models.roles.task', input: { task: small }, provider: 'openai-key' },
      {
        what: 'models.selectable.deep',
        input: {
          taskModels: { deep: { choice: large, about: 'The deep model', asksFirst: true } },
        },
        provider: 'anthropic-key',
      },
      {
        what: 'models.profiles.spare',
        input: {
          taskModels: {
            spare: { choice: small, about: 'orchard-small, from v1.', asksFirst: true },
          },
        },
        provider: 'openai-key',
      },
    ],
    unrepresentable: [ctx.limits],
  });
});

test('it reports a profile with an address of its own once, and each role that names it', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: { daily: { ...ctx.daily, base_url: 'https://models.orchard.test/v1' } },
    roles: { conversation: 'daily', task: 'daily' },
  });

  expect(conversion).toStrictEqual({
    changes: [],
    unrepresentable: [
      { what: 'models.roles.conversation', detail: "the profile it names didn't come over" },
      { what: 'models.roles.task', detail: "the profile it names didn't come over" },
      {
        what: 'models.profiles.daily',
        detail:
          'it runs at an address that only the deployment sets: set the NIXIE_MODEL settings to it, and its prices do not come over',
      },
      ctx.limits,
    ],
  });
});

test('it reports the activity role, and a role whose profile the config lacks', () => {
  const ctx = setupTest();

  const conversion = collectModelsConversion({
    profiles: {},
    roles: { conversation: 'daily', activity: 'quick' },
  });

  expect(conversion).toStrictEqual({
    changes: [],
    unrepresentable: [
      { what: 'models.roles.conversation', detail: 'the profile it names is not in the config' },
      {
        what: 'models.roles.activity',
        detail: 'v2 has no activity role, so no activity call runs on a model',
      },
      ctx.limits,
    ],
  });
});

test('it reads nothing from a config with no models section', () => {
  expect(collectModelsConversion(undefined)).toStrictEqual({
    changes: [],
    unrepresentable: [
      { what: 'models', detail: 'the v1 config has no models section, so nothing was read' },
    ],
  });
});
