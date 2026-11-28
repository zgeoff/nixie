import { expect, test } from 'bun:test';
import { buildQueryUtils } from '@heynixie/contract';
import { hashKey } from '@tanstack/react-query';
import { buildBrowserClient } from '../client/build-browser-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { renderRoute } from '../test-utils/render-route';

test('it reads the mandates once for the route and once when the live stream opens, and never when the page mounts', async () => {
  const queryUtils = buildQueryUtils(buildBrowserClient());

  await createDeviceSession();

  const rendered = renderRoute('/mandates');
  const queryKey = queryUtils.rules.listMandates.queryKey();
  const actions: string[] = [];

  const unsubscribe = rendered.queryClient.getQueryCache().subscribe((event) => {
    if (
      event.type === 'updated' &&
      event.query.queryHash === hashKey(queryKey) &&
      (event.action.type === 'fetch' || event.action.type === 'invalidate')
    ) {
      actions.push(event.action.type);
    }
  });

  await rendered.findByText('No mandate is in force.');

  unsubscribe();

  const state = rendered.queryClient.getQueryState(queryKey);

  expect({
    dataUpdateCount: state?.dataUpdateCount,
    fetchStatus: state?.fetchStatus,
    invalidations: actions.filter((action) => action === 'invalidate').length,
  }).toStrictEqual({ dataUpdateCount: 2, fetchStatus: 'idle', invalidations: 1 });
});
