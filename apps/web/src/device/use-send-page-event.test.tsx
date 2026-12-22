import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { createFakeClock } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import { createDeviceSession } from '../test-utils/create-device-session';
import { server } from '../test-utils/mocks/server';
import { renderHook } from '../test-utils/render-hook';
import { useSendPageEvent } from './use-send-page-event';

function setupTest() {
  const sent: string[] = [];

  server.use(
    http.post('*/rpc/devices/pageEvent', () => {
      sent.push('event');

      return HttpResponse.json({ json: {}, meta: [] });
    }),
  );

  const send = { region: 'garden', shown: 'v1', name: 'watered', data: undefined, wake: false };

  return { sent, send, clock: createFakeClock({ startMs: 1_900_000_000_000 }) };
}

test('it lets a region send one event a second by the clock it is given', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const hook = renderHook(() => useSendPageEvent(), { clock: ctx.clock });

  act(() => {
    hook.result.current(ctx.send);
    hook.result.current(ctx.send);
  });

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  act(() => {
    ctx.clock.advance(1000);
    hook.result.current(ctx.send);
  });

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(2);
  });
});
