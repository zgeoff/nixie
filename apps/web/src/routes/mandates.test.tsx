import { expect, test } from 'bun:test';
import { buildQueryUtils } from '@heynixie/contract';
import type { QueryCacheNotifyEvent } from '@tanstack/react-query';
import { hashKey } from '@tanstack/react-query';
import { buildBrowserClient } from '../client/build-browser-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { renderRoute } from '../test-utils/render-route';
import { sendTestRequest } from '../test-utils/send-test-request';

test('it reads the mandates once for the route and once when the live stream opens, and never when the page mounts', async () => {
  const queryUtils = buildQueryUtils(buildBrowserClient(sendTestRequest));

  await createDeviceSession();

  const rendered = renderRoute('/mandates');
  const queryKey = queryUtils.rules.listMandates.queryKey();
  const events: QueryCacheNotifyEvent[] = [];

  const unsubscribe = rendered.queryClient.getQueryCache().subscribe((event) => {
    events.push(event);
  });

  await rendered.findByText('No mandate is in force.');

  unsubscribe();

  const state = rendered.queryClient.getQueryState(queryKey);

  expect({
    dataUpdateCount: state?.dataUpdateCount,
    fetchStatus: state?.fetchStatus,
    invalidations: events.filter(
      (event) =>
        event.type === 'updated' &&
        event.action.type === 'invalidate' &&
        event.query.queryHash === hashKey(queryKey),
    ).length,
  }).toStrictEqual({ dataUpdateCount: 2, fetchStatus: 'idle', invalidations: 1 });
});
