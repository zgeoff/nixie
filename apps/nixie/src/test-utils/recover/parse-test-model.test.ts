import { expect, test } from 'bun:test';
import { parseTestModel } from './parse-test-model.ts';

test('it keeps the plan request format and path of a loopback model', () => {
  const options = {
    baseURL: 'http://127.0.0.1:5432/claude',
    model: 'claude-haiku-5-5',
    effort: 'low',
    contextWindow: 200_000,
    plan: true,
  } as const;

  expect(parseTestModel(JSON.stringify(options))).toStrictEqual(options);
});

test('it accepts a loopback model with no plan flag', () => {
  const options = {
    baseURL: 'http://[::1]:5432',
    model: 'scripted',
    effort: 'medium',
    contextWindow: 500,
  } as const;

  expect(parseTestModel(JSON.stringify(options))).toStrictEqual(options);
});

test.each(['https://models.example.test', 'http://user@localhost:5432'])(
  'it rejects a model URL that is outside loopback or carries a credential: %s',
  (baseURL) => {
    const text = JSON.stringify({
      baseURL,
      model: 'scripted',
      effort: 'medium',
      contextWindow: 500,
    });

    expect(() => parseTestModel(text)).toThrow('use a loopback URL');
  },
);

test.each([
  { change: { effort: 'high' }, issue: 'effort' },
  { change: { contextWindow: 0 }, issue: 'contextWindow' },
  { change: { plan: 'true' }, issue: 'plan' },
  { change: { key: 'fixture-value' }, issue: 'Unrecognized key' },
])('it reports $issue for invalid model options', (row) => {
  const text = JSON.stringify({
    baseURL: 'http://localhost:5432',
    model: 'scripted',
    effort: 'medium',
    contextWindow: 500,
    ...row.change,
  });

  expect(() => parseTestModel(text)).toThrow(row.issue);
});
