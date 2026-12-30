import { expect, mock, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { PauseControl } from './pause-control.tsx';

test('it pauses nixie, then says so to the menu it stands in', async () => {
  const stub = buildStubNixie({ 'kernel.pause': null });
  const onPaused = mock(() => {});
  const user = userEvent.setup();

  const rendered = render(<PauseControl className="" holds={[]} onPaused={onPaused} />, {
    nixie: stub.nixie,
  });

  await user.click(rendered.getByRole('button', { name: 'Pause nixie' }));

  await waitFor(() => {
    expect(onPaused).toHaveBeenCalledOnce();
  });

  expect(stub.calls.map((call) => call.operation)).toStrictEqual(['kernel.pause']);
});

test('it offers no pause while nixie is paused', () => {
  const rendered = render(
    <PauseControl
      className=""
      holds={[
        {
          subject: { type: 'kernel.everything', id: 'everything' },
          reason: 'kernel.paused',
          sinceMs: 1_800_000_000_000,
        },
      ]}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.queryByRole('button')).toBeNull();
});
