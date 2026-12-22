import { expect, test } from 'bun:test';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import type { LintRule } from '../types.ts';
import { collectRuleReports } from './collect-rule-reports.ts';

async function setupTest() {
  const parser = await readOxcParser();

  return {
    collectReports: (rule: LintRule, source: string, options?: unknown) =>
      collectRuleReports(parser, rule, { path: '/repo/src/lamp.ts', source, options }),
  };
}

test('it collects each report of a rule, with the message and its data', async () => {
  const ctx = await setupTest();

  const reports = ctx.collectReports(
    {
      create: (context) => ({
        Identifier: (node) => {
          context.report({ messageId: 'named', data: { name: node.name } });
        },
      }),
    },
    'const lamp = shade;\n',
  );

  expect(reports).toStrictEqual([
    { messageId: 'named', data: { name: 'lamp' } },
    { messageId: 'named', data: { name: 'shade' } },
  ]);
});

test("it gives a rule the file's path and the options", async () => {
  const ctx = await setupTest();

  const reports = ctx.collectReports(
    {
      create: (context) => ({
        Program: () => {
          context.report({
            messageId: 'seen',
            data: { path: context.physicalFilename, options: JSON.stringify(context.options) },
          });
        },
      }),
    },
    '',
    { allow: ['src/'] },
  );

  expect(reports).toStrictEqual([
    { messageId: 'seen', data: { path: '/repo/src/lamp.ts', options: '[{"allow":["src/"]}]' } },
  ]);
});
