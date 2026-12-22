import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import invariant from 'tiny-invariant';
import { createDeviceSession } from '../test-utils/create-device-session';
import { deviceStore } from '../test-utils/mocks/device-store';
import { renderHook } from '../test-utils/render-hook';
import { usePageStatus } from './use-page-status';

test('it sends unmount last even while a previous report is in flight', async () => {
  await createDeviceSession();

  const page = crypto.randomUUID();
  const rendered = renderHook(() => usePageStatus(page));
  const inputKey = crypto.randomUUID();

  rendered.result.current({ inputKey, handlers: ['onData'] });
  rendered.unmount();

  await waitFor(() => {
    expect(deviceStore.pageStatuses.at(-1)?.status).toBeNull();
  });

  const view = deviceStore.pageStatuses[0]?.view;

  invariant(view !== undefined);

  expect(deviceStore.pageStatuses).toStrictEqual([
    { page, view, status: { inputKey, handlers: ['onData'] } },
    { page, view, status: null },
  ]);
});
