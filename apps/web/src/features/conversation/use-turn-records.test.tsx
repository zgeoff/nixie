import { expect, test } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildMockTranscriptRecord } from './test-utils/build-mock-transcript-record.ts';
import { useTurnRecords } from './use-turn-records.ts';

interface RecordsProps {
  readonly pageStarts: readonly number[];
}

function setupTest() {
  const streams = buildLiveStreams();
  const stub = buildStubNixie({});

  // the newest 200 records are of this second, and the context was rebuilt long before them
  const rebuilt = buildMockTranscriptRecord({ eventID: 'rebuilt', kind: 'renewed', atMs: 1000 });

  const later = Array.from({ length: 200 }, (_, index) =>
    buildMockTranscriptRecord({ eventID: `later-${index}`, atMs: 9000 + index }),
  );

  stub.updateValueByInput('agent.transcript', (input) =>
    [rebuilt, ...later].slice(-Number(pickField(input, 'limit'))),
  );

  const Records = (props: RecordsProps): ReactNode => {
    const [pageStarts, setPageStarts] = useState(props.pageStarts);
    const view = useTurnRecords(false, pageStarts);
    const hasRebuilt = view.records.some((record) => record.eventID === rebuilt.eventID);

    return (
      <>
        <p>{hasRebuilt ? 'rebuilt' : 'none'}</p>
        <output>{view.records.length}</output>
        <button
          onClick={() => {
            setPageStarts([500, ...pageStarts]);
          }}
          type="button"
        >
          Load an earlier page
        </button>
      </>
    );
  };

  return {
    streams,
    holdRecords: () => stub.hold('agent.transcript'),
    collectLimits: () =>
      stub.calls
        .filter((call) => call.operation === 'agent.transcript')
        .map((call) => pickField(call.input, 'limit')),
    render: (pageStarts: readonly number[]) =>
      render(
        <LiveProvider onRefused={() => {}}>
          <Records pageStarts={pageStarts} />
        </LiveProvider>,
        {
          nixie: {
            ...stub.nixie,
            client: { ...stub.nixie.client, follow: streams.clientFollow },
          },
        },
      ),
  };
}

test('it reads back to the oldest message shown, so a rebuilt context shows however far back it was', async () => {
  const ctx = setupTest();
  const rendered = ctx.render([500, 9100]);

  const line = await rendered.findByText('rebuilt');

  expect(line).toBeVisible();
  expect(ctx.collectLimits()).toStrictEqual([200, 400]);
});

test('it reads once when the newest records reach past the oldest message shown', async () => {
  const ctx = setupTest();
  const rendered = ctx.render([9100]);

  await waitFor(() => {
    expect(ctx.collectLimits()).toStrictEqual([200]);
  });

  expect(rendered.getByText('none')).toBeVisible();
});

test('it keeps the transcript when another thread is erased', async () => {
  const ctx = setupTest();
  const rendered = ctx.render([500]);

  await rendered.findByText('rebuilt');

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'agent.thread', id: 'tasks/field' },
    }),
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'agent.turn-ended',
      subject: { type: 'agent.thread', id: 'conversation' },
      clear: { outcome: 'failed' },
    }),
  });

  await waitFor(() => {
    expect(ctx.collectLimits()).toStrictEqual([200, 400, 400]);
  });

  expect(rendered.getByText('rebuilt')).toBeVisible();
});

test('it drops the records as a forget lands, though the read after it fails', async () => {
  const ctx = setupTest();
  const rendered = ctx.render([500]);

  await rendered.findByText('rebuilt');

  const failing = ctx.holdRecords();

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'agent.thread', id: 'conversation' },
    }),
  });

  await rendered.findByText('none');

  failing.reject(new TypeError('Failed to fetch'));

  await waitFor(() => {
    expect(ctx.collectLimits()).toStrictEqual([200, 400, 400]);
  });

  expect(rendered.getByText('none')).toBeVisible();
});

test('it drops the records as a forget lands while the read of an earlier page is on its way', async () => {
  const ctx = setupTest();
  const rendered = ctx.render([9100]);

  await waitFor(() => {
    expect(rendered.getByRole('status')).toHaveTextContent('200');
  });

  ctx.holdRecords();
  fireEvent.click(rendered.getByRole('button', { name: 'Load an earlier page' }));

  await waitFor(() => {
    expect(ctx.collectLimits()).toStrictEqual([200, 400]);
  });

  const shownBefore = rendered.getByRole('status').textContent;

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'agent.thread', id: 'conversation' },
    }),
  });

  await waitFor(() => {
    expect(rendered.getByRole('status').textContent).toBe('0');
  });

  expect(shownBefore).toBe('200');
});

test('it reads the records again once a summary comes, so the page has its words', async () => {
  const ctx = setupTest();

  ctx.render([9100]);

  await waitFor(() => {
    expect([ctx.streams.countOpen(), ctx.collectLimits()]).toStrictEqual([1, [200]]);
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'agent.compacted',
      subject: { type: 'agent.thread', id: 'conversation' },
    }),
  });

  await waitFor(() => {
    expect(ctx.collectLimits()).toStrictEqual([200, 200]);
  });
});

test('it reads the records again after a forget, which may take the words of a summary', async () => {
  const ctx = setupTest();

  ctx.render([9100]);

  await waitFor(() => {
    expect([ctx.streams.countOpen(), ctx.collectLimits()]).toStrictEqual([1, [200]]);
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'agent.thread', id: 'conversation' },
    }),
  });

  await waitFor(() => {
    expect(ctx.collectLimits()).toStrictEqual([200, 200]);
  });
});
