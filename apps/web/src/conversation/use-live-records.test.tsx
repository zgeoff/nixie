import { expect, mock, onTestFinished, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { HttpResponse, delay, http } from 'msw';
import { buildStubTimer } from '../test-utils/build-stub-timer';
import { createDeviceSession } from '../test-utils/create-device-session';
import { mockLive, publishMockActivity } from '../test-utils/mocks/mock-live';
import { server } from '../test-utils/mocks/server';
import { store } from '../test-utils/mocks/store';
import { renderHook } from '../test-utils/render-hook';
import { useLiveRecords } from './use-live-records';

function setupTest() {
  const follows = mock<(body: unknown) => void>();

  server.use(
    http.post('*/rpc/live/follow', async (info) => {
      const body: unknown = await info.request.clone().json();

      follows(body);
    }),
  );

  return {
    follows,
    timer: buildStubTimer(),
    useRecords: (afterSequence: number | undefined) =>
      useLiveRecords('conversation', afterSequence),
  };
}

test('it delivers a tool call and its result within a second of the API recording them', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const hook = renderHook(() => ctx.useRecords(0));

  await store.records.create({ kind: 'tool_called' });
  await store.records.create({ kind: 'tool_result' });

  await waitFor(
    () => {
      expect(hook.result.current.records.map((record) => record.kind)).toStrictEqual([
        'tool_called',
        'tool_result',
      ]);
    },
    { timeout: 1000 },
  );
});

test('it drops the records it delivered before a reset once the reset arrives', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const hook = renderHook(() => ctx.useRecords(0));

  await store.records.create({ kind: 'tool_called' });

  await waitFor(() => {
    expect(hook.result.current.records).toHaveLength(1);
  });

  await store.records.create({ kind: 'log_reset' });
  await store.records.create({ kind: 'tool_result' });

  await waitFor(() => {
    expect(hook.result.current.records.map((record) => record.kind)).toStrictEqual([
      'log_reset',
      'tool_result',
    ]);
  });
});

test('it catches up after the stream drops, with no gap and no repeat', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const hook = renderHook(() => ctx.useRecords(0));

  const one = await store.records.create({ kind: 'tool_called' });

  await waitFor(() => {
    expect(hook.result.current.records).toHaveLength(1);
  });

  server.use(http.post('*/rpc/live/follow', () => HttpResponse.error(), { once: true }));
  globalThis.dispatchEvent(new Event('online'));

  const two = await store.records.create({ kind: 'tool_result' });

  await waitFor(
    () => {
      expect(hook.result.current.records.map((record) => record.sequence)).toStrictEqual([
        one.sequence,
        two.sequence,
      ]);
    },
    { timeout: 3000 },
  );

  expect(ctx.follows).toHaveBeenLastCalledWith({
    json: {
      activity: true,
      afterSequence: one.sequence,
      clipPayloads: true,
      thread: 'conversation',
    },
  });
});

test('it follows records alone when an older server rejects the activity option', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  server.use(
    http.post(
      '*/rpc/live/follow',
      () =>
        HttpResponse.json(
          { json: { defined: false, code: 'BAD_REQUEST', status: 400, message: 'Unknown field' } },
          { status: 400 },
        ),
      { once: true },
    ),
  );

  const hook = renderHook(() => ctx.useRecords(0), { startTimer: ctx.timer.startTimer });

  await store.records.create({ kind: 'tool_called' });

  await waitFor(() => {
    expect(hook.result.current.records).toHaveLength(1);
  });

  expect(ctx.follows).toHaveBeenLastCalledWith({
    json: { afterSequence: 0, clipPayloads: true, thread: 'conversation' },
  });
});

test('it keeps following records from the same cursor without activity while hidden', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const hook = renderHook(() => ctx.useRecords(0));

  const call = await store.records.create({ kind: 'tool_called' });

  await waitFor(() => {
    expect(hook.result.current.records).toHaveLength(1);
  });

  publishMockActivity('conversation', 'Sorting the seeds…');

  await waitFor(() => {
    expect(hook.result.current.activityText).toBe('Sorting the seeds…');
  });

  Object.defineProperty(globalThis.document, 'visibilityState', {
    configurable: true,
    get: () => 'hidden',
  });

  onTestFinished(() => {
    Reflect.deleteProperty(globalThis.document, 'visibilityState');
  });

  globalThis.document.dispatchEvent(new Event('visibilitychange'));

  await waitFor(() => {
    expect(ctx.follows).toHaveBeenLastCalledWith({
      json: { afterSequence: call.sequence, clipPayloads: true, thread: 'conversation' },
    });
  });

  expect(hook.result.current.activityText).toBeNull();
});

test.each(['record.forget_started', 'model.turn_ended', 'log_reset'])(
  'it drops the activity line on %s without waiting for another line',
  async (kind) => {
    const ctx = setupTest();

    await createDeviceSession();

    const hook = renderHook(() => ctx.useRecords(0));

    const call = await store.records.create({ kind: 'tool_called' });

    await waitFor(() => {
      expect(hook.result.current.records).toHaveLength(1);
    });

    publishMockActivity('conversation', 'Sorting by colour…');

    await waitFor(() => {
      expect(hook.result.current.activityText).toBe('Sorting by colour…');
    });

    const removal = kind === 'record.forget_started' ? { forget: { sequence: call.sequence } } : {};

    await store.records.create({ kind, ...removal });

    await waitFor(() => {
      expect(hook.result.current.activityText).toBeNull();
    });
  },
);

test('it drops the activity line when the connection breaks', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const hook = renderHook(() => ctx.useRecords(0));

  await waitFor(() => {
    expect(mockLive.openCount).toBe(1);
  });

  publishMockActivity('conversation', 'Finding the footpath…');

  await waitFor(() => {
    expect(hook.result.current.activityText).toBe('Finding the footpath…');
  });

  server.use(http.post('*/rpc/live/follow', () => HttpResponse.error()));
  globalThis.dispatchEvent(new Event('online'));

  await waitFor(() => {
    expect(hook.result.current.activityText).toBeNull();
  });
});

test('it follows the log again at once when the page becomes visible', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const stalled = mock();

  server.use(
    http.post(
      '*/rpc/live/follow',
      () => {
        stalled();

        return new HttpResponse(new ReadableStream(), {
          headers: { 'content-type': 'text/event-stream' },
        });
      },
      { once: true },
    ),
  );

  const hook = renderHook(() => ctx.useRecords(0));

  await waitFor(() => {
    expect(stalled).toHaveBeenCalledOnce();
  });

  await store.records.create({ kind: 'tool_called' });

  globalThis.document.dispatchEvent(new Event('visibilitychange'));

  await waitFor(
    () => {
      expect(hook.result.current.records.map((record) => record.kind)).toStrictEqual([
        'tool_called',
      ]);
    },
    { timeout: 500 },
  );

  expect(ctx.follows).toHaveBeenCalledOnce();
});

test('it keeps reporting live updates unavailable while the API refuses a revoked session', async () => {
  const ctx = setupTest();

  const session = await createDeviceSession();

  const reported: boolean[] = [];

  await store.sessions.update(session, {
    data(draft) {
      draft.revokedAt = new Date();
    },
  });

  server.use(
    http.post('*/rpc/live/follow', async () => {
      await delay(20);
    }),
  );

  renderHook(
    () => {
      const live = ctx.useRecords(0);

      reported.push(live.unavailable);

      return live;
    },
    { startTimer: ctx.timer.startTimer },
  );

  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();

  expect(reported.slice(reported.indexOf(true))).toSatisfyAll(
    (unavailable: boolean) => unavailable,
  );
});

test('it keeps live updates available after two failed attempts in a row', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  server.use(http.post('*/rpc/live/follow', () => HttpResponse.error()));

  const hook = renderHook(() => ctx.useRecords(0), { startTimer: ctx.timer.startTimer });

  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(1);
  });

  await act(() => Promise.resolve());

  expect(hook.result.current.unavailable).toBeFalse();
});

test('it reports live updates unavailable after three failed attempts in a row', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  server.use(http.post('*/rpc/live/follow', () => HttpResponse.error()));

  const hook = renderHook(() => ctx.useRecords(0), { startTimer: ctx.timer.startTimer });

  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(hook.result.current.unavailable).toBeTrue();
  });
});

test('it clears the unavailable report once the stream connects again', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  server.use(
    http.post('*/rpc/live/follow', () => HttpResponse.error(), { once: true }),
    http.post('*/rpc/live/follow', () => HttpResponse.error(), { once: true }),
    http.post('*/rpc/live/follow', () => HttpResponse.error(), { once: true }),
  );

  const hook = renderHook(() => ctx.useRecords(0), { startTimer: ctx.timer.startTimer });

  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(hook.result.current.unavailable).toBeTrue();
  });

  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(hook.result.current.unavailable).toBeFalse();
  });
});
