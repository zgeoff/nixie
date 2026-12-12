import { expect, onTestFinished, test } from 'bun:test';
import { startTestModelGateway } from '@heynixie/model-gateway/test-utils';
import { startScriptedModel } from '@heynixie/testing';
import { spendRouteModel } from './constants';
import { sendSpendProbe } from './send-spend-probe';

async function setupTest() {
  const model = startScriptedModel();

  onTestFinished(() => model.stop());

  const gateway = await startTestModelGateway({
    upstreamURL: model.url,
    model: spendRouteModel,
    periods: {
      zone: 'Australia/Sydney',
      countBySandbox: true,
      secondProvider: { id: 'reserve', limits: { day: 1.5, month: 50 } },
      secondRoute: { id: 'second', limits: null, provider: 'reserve' },
    },
  });

  return { model, gateway };
}

test('it refuses the second probe of the route second once the first trips its provider day limit', async () => {
  const ctx = await setupTest();

  await sendSpendProbe(ctx.gateway, ctx.model, 'second');

  const second = await sendSpendProbe(ctx.gateway, ctx.model, 'second');

  expect(second).toStrictEqual({
    status: 403,
    error: {
      type: 'limit_reached',
      counter: 'provider_day',
      route: 'second',
      provider: 'reserve',
    },
  });
});
