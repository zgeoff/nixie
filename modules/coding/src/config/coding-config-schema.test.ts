import { expect, test } from 'bun:test';
import { codingConfigSchema } from './coding-config-schema';

function setupTest() {
  const atc = {
    url: 'https://atc.example.net/mcp',
    principal: 'service:nixie',
    token: 'deployment:atc_token',
    targets: [
      { daemon: 'laptop', target: 'local' },
      { daemon: 'cloud', target: 'cloud' },
    ],
    defaultTarget: 'cloud/cloud',
  };

  return { atc };
}

test('it gives the default wake sets to a section that holds only the atc block', () => {
  const ctx = setupTest();

  expect(codingConfigSchema.parse({ atc: ctx.atc })).toStrictEqual({
    atc: ctx.atc,
    wake: {
      started: ['waiting', 'idle', 'blocked', 'decision', 'ended', 'gone'],
      joined: ['waiting', 'ended', 'gone'],
    },
    toolWaitMs: 5000,
  });
});

test('it refuses a section with no atc block', () => {
  expect(
    codingConfigSchema.safeParse({}).error?.issues.map((issue) => issue.path.join('.')),
  ).toStrictEqual(['atc']);
});

test('it reads the atc block', () => {
  const ctx = setupTest();

  expect(codingConfigSchema.parse({ atc: ctx.atc }).atc).toStrictEqual(ctx.atc);
});

test.each([
  { label: 'a url that is not https', change: { url: 'http://atc.example.net/mcp' }, path: 'url' },
  {
    label: 'a token that is no deployment reference',
    change: { token: 'atc_token' },
    path: 'token',
  },
  {
    label: 'a default target outside the targets',
    change: { defaultTarget: 'cloud/other' },
    path: 'defaultTarget',
  },
])('it refuses $label', (row) => {
  const ctx = setupTest();
  const result = codingConfigSchema.safeParse({ atc: { ...ctx.atc, ...row.change } });

  expect(result.error?.issues.map((issue) => issue.path.join('.'))).toStrictEqual([
    `atc.${row.path}`,
  ]);
});
