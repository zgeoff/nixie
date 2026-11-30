import { expect, onTestFinished, test } from 'bun:test';
import { resumeRefusals, taskRaiseHooks } from '@heynixie/api';
import { startTestSpend } from '@heynixie/spend/test-utils';
import { holdSources } from '@heynixie/tasks/task';
import { fillSpendLists } from './fill-spend-lists';

function setupTest() {
  onTestFinished(() => {
    resumeRefusals.set([]);
    taskRaiseHooks.set([]);
    holdSources.set([]);
  });
}

test('it adds a resume refusal, a raise hook and a hold when the config sets spendStop', async () => {
  setupTest();

  const spend = await startTestSpend();

  fillSpendLists(spend.context);

  expect({
    refusals: resumeRefusals.list().length,
    hooks: taskRaiseHooks.list().length,
    holds: holdSources.list().map((source) => source.reason),
  }).toStrictEqual({ refusals: 1, hooks: 1, holds: ['spend'] });
});

test('it leaves the lists empty when the config sets no spendStop', async () => {
  setupTest();

  const spend = await startTestSpend();

  fillSpendLists(spend.context);
  fillSpendLists(null);

  expect({
    refusals: resumeRefusals.list(),
    hooks: taskRaiseHooks.list(),
    holds: holdSources.list(),
  }).toStrictEqual({ refusals: [], hooks: [], holds: [] });
});
