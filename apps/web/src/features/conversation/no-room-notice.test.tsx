import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { NoRoomNotice } from './no-room-notice.tsx';

function setupTest(refusal: unknown) {
  const stub = buildStubNixie({
    'kernel.result': {
      result: {
        kind: 'refused',
        actionID: 'action-1',
        refusal,
        sentence: "The stall has used today's allowance. It works again on 4 November.",
      },
      input: { kind: 'private' },
      card: null,
    },
  });

  return {
    stub,
    render: (refusedActionID: string | null) =>
      render(
        <LiveProvider onRefused={() => {}}>
          <NoRoomNotice refusedActionID={refusedActionID} />
        </LiveProvider>,
        { nixie: stub.nixie },
      ),
  };
}

test('it shows the refusal of a paid tool that has no room, in its own words', async () => {
  const ctx = setupTest({ kind: 'no-room' });
  const rendered = ctx.render('action-1');

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent(
    "The stall has used today's allowance. It works again on 4 November.",
  );
});

test('it shows nothing for a call that was refused for something else', async () => {
  const ctx = setupTest({ kind: 'no-stall' });
  const rendered = ctx.render('action-1');

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('kernel.result');
  });

  expect(rendered.queryByRole('status')).toBeNull();
});

test('it reads nothing while no call was refused', () => {
  const ctx = setupTest({ kind: 'no-room' });
  const rendered = ctx.render(null);

  expect([rendered.queryByRole('status'), ctx.stub.calls]).toStrictEqual([null, []]);
});
