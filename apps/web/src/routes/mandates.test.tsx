import { expect, test } from 'bun:test';
import { buildQueryUtils } from '@heynixie/contract';
import { buildBrowserClient } from '../client/build-browser-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { renderRoute } from '../test-utils/render-route';

test('it reads the mandates once for the route and once more when the live stream opens, and none when the page mounts', async () => {
  const queryUtils = buildQueryUtils(buildBrowserClient());

  await createDeviceSession();

  const rendered = renderRoute('/mandates');

  await rendered.findByText('No mandate is in force.');

  const state = rendered.queryClient.getQueryState(queryUtils.rules.listMandates.queryKey());

  expect({
    dataUpdateCount: state?.dataUpdateCount === 2 ? 'route and live open' : state?.dataUpdateCount,
    fetchStatus: state?.fetchStatus,
  }).toStrictEqual({ dataUpdateCount: 'route and live open', fetchStatus: 'idle' });
});
