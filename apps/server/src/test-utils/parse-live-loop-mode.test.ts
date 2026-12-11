import { expect, test } from 'bun:test';
import { parseLiveLoopMode } from './parse-live-loop-mode';

test.each([
  { name: 'nothing live is set', env: { NIXIE_IMP_TEST_URL: 'http://impd.test:7000' } },
  { name: 'the mode is empty', env: { NIXIE_IMP_LIVE_LOOP: '' } },
])('it turns the live rows off when $name', (row) => {
  expect(parseLiveLoopMode(row.env)).toBeNull();
});

test.each([
  {
    credential: 'anthropic-key',
    variables: { NIXIE_IMP_LIVE_LOOP_SECRET: 'harbour-key' },
    expected: {
      row: 'held-secret',
      api: 'anthropic-messages',
      baseURL: 'https://api.anthropic.com',
      isPlanLogin: false,
    },
  },
  {
    credential: 'claude-plan',
    variables: { NIXIE_IMP_LIVE_LOOP_SECRET: 'harbour-key' },
    expected: {
      row: 'held-secret',
      api: 'anthropic-messages',
      baseURL: 'https://api.anthropic.com',
      isPlanLogin: true,
    },
  },
  {
    credential: 'openai-key',
    variables: { NIXIE_IMP_LIVE_LOOP_SECRET: 'harbour-key' },
    expected: {
      row: 'held-secret',
      api: 'openai-responses',
      baseURL: 'https://api.openai.com/v1',
      isPlanLogin: false,
    },
  },
  {
    credential: 'chatgpt-plan',
    variables: {
      NIXIE_IMP_TEST_CODEX_PLAN_GATEWAY: 'http://gateway.test:8080',
      NIXIE_IMP_TEST_CODEX_PLAN_CONTROL: 'http://gateway.test:8081',
      NIXIE_IMP_TEST_CODEX_PLAN_CONTROL_TOKEN: 'harbour-control',
      NIXIE_IMP_TEST_CODEX_PLAN_ROUTE_KEY: 'harbour-route',
    },
    expected: {
      row: 'plan-route',
      api: 'openai-responses',
      baseURL: 'https://chatgpt.com',
      isPlanLogin: true,
    },
  },
])('it turns on the one row of $credential when it is set with its variables', (row) => {
  const env = {
    NIXIE_IMP_LIVE_LOOP: row.credential,
    NIXIE_IMP_TEST_URL: 'http://impd.test:7000',
    NIXIE_IMP_TEST_TOKEN: 'harbour-token',
    NIXIE_IMP_TEST_LOOP_MANIFEST: '/tmp/harbour-manifest.json',
    NIXIE_IMP_LIVE_LOOP_MODEL: 'harbour-model',
    ...row.variables,
  };

  expect(parseLiveLoopMode(env)).toStrictEqual({ credential: row.credential, ...row.expected });
});

test.each([
  { name: '1', value: '1' },
  { name: 'a row name', value: 'held-secret' },
  { name: 'two credentials', value: 'anthropic-key,chatgpt-plan' },
])('it refuses a mode of $name and lists the valid ones', (row) => {
  expect(() => parseLiveLoopMode({ NIXIE_IMP_LIVE_LOOP: row.value })).toThrowWithMessage(
    Error,
    'NIXIE_IMP_LIVE_LOOP names no credential: set NIXIE_IMP_LIVE_LOOP to one of anthropic-key, claude-plan, openai-key, chatgpt-plan',
  );
});

test.each([
  { name: 'NIXIE_IMP_LIVE_LOOP_MODEL', env: { NIXIE_IMP_LIVE_LOOP_MODEL: 'harbour-model' } },
  { name: 'NIXIE_IMP_LIVE_LOOP_SECRET', env: { NIXIE_IMP_LIVE_LOOP_SECRET: 'harbour-key' } },
  {
    name: 'NIXIE_IMP_TEST_CODEX_PLAN_CONTROL_TOKEN',
    env: { NIXIE_IMP_TEST_CODEX_PLAN_CONTROL_TOKEN: 'harbour-control' },
  },
  {
    name: 'NIXIE_IMP_TEST_CODEX_PLAN_ROUTE_KEY',
    env: { NIXIE_IMP_TEST_CODEX_PLAN_ROUTE_KEY: 'harbour-route' },
  },
])('it refuses $name with no mode, and lists the valid ones', (row) => {
  expect(() => parseLiveLoopMode(row.env)).toThrowWithMessage(
    Error,
    `${row.name} is set but NIXIE_IMP_LIVE_LOOP is not: set NIXIE_IMP_LIVE_LOOP to one of anthropic-key, claude-plan, openai-key, chatgpt-plan`,
  );
});

test('it refuses a key mode that lacks its secret, and names the mode and the secret variable', () => {
  expect(() =>
    parseLiveLoopMode({
      NIXIE_IMP_LIVE_LOOP: 'anthropic-key',
      NIXIE_IMP_TEST_URL: 'http://impd.test:7000',
      NIXIE_IMP_TEST_TOKEN: 'harbour-token',
      NIXIE_IMP_TEST_LOOP_MANIFEST: '/tmp/harbour-manifest.json',
      NIXIE_IMP_LIVE_LOOP_MODEL: 'harbour-model',
    }),
  ).toThrowWithMessage(
    Error,
    'NIXIE_IMP_LIVE_LOOP is anthropic-key, which needs NIXIE_IMP_LIVE_LOOP_SECRET',
  );
});

test('it refuses a mode that lacks its variables, and names each one missing', () => {
  expect(() =>
    parseLiveLoopMode({
      NIXIE_IMP_LIVE_LOOP: 'chatgpt-plan',
      NIXIE_IMP_TEST_URL: 'http://impd.test:7000',
      NIXIE_IMP_TEST_TOKEN: 'harbour-token',
      NIXIE_IMP_TEST_LOOP_MANIFEST: '/tmp/harbour-manifest.json',
      NIXIE_IMP_TEST_CODEX_PLAN_GATEWAY: 'http://gateway.test:8080',
    }),
  ).toThrowWithMessage(
    Error,
    'NIXIE_IMP_LIVE_LOOP is chatgpt-plan, which needs NIXIE_IMP_LIVE_LOOP_MODEL, NIXIE_IMP_TEST_CODEX_PLAN_CONTROL, NIXIE_IMP_TEST_CODEX_PLAN_CONTROL_TOKEN, NIXIE_IMP_TEST_CODEX_PLAN_ROUTE_KEY',
  );
});
