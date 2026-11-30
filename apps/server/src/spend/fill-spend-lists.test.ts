import { expect, onTestFinished, test } from 'bun:test';
import { resumeRefusals, taskRaiseHooks } from '@heynixie/api';
import { startTestSpend } from '@heynixie/spend/test-utils';
import { fillSpendLists } from './fill-spend-lists';

function setupTest() {
  onTestFinished(() => {
    resumeRefusals.set([]);
    taskRaiseHooks.set([]);
  });
}

test('it adds a resume refusal and a raise hook when the config sets spendStop', async () => {
  setupTest();

  const spend = await startTestSpend();

  fillSpendLists(spend.context);

  expect({
    refusals: resumeRefusals.list().length,
    hooks: taskRaiseHooks.list().length,
  }).toStrictEqual({ refusals: 1, hooks: 1 });
});

test('it leaves both lists empty when the config sets no spendStop', async () => {
  setupTest();

  const spend = await startTestSpend();

  fillSpendLists(spend.context);
  fillSpendLists(null);

  expect({
    refusals: resumeRefusals.list(),
    hooks: taskRaiseHooks.list(),
  }).toStrictEqual({ refusals: [], hooks: [] });
});
