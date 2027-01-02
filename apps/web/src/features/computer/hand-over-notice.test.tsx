import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { HandOverNotice } from './hand-over-notice.tsx';
import { TakeOverRequestContext } from './take-over-request-context.ts';

test('it says why nixie asks for a take-over, and passes your press on to the page', async () => {
  const stub = buildStubNixie({});
  const asked = { count: 0 };

  const request = {
    isChecking: false,
    isCurrent: () => true,
    reason: 'the shop wants a code',
    isAsked: false,
    ask: () => {
      asked.count += 1;
    },
    clear: () => {},
  };

  const rendered = renderWithRouter(
    <TakeOverRequestContext value={request}>
      <HandOverNotice />
    </TakeOverRequestContext>,
    { nixie: stub.nixie },
  );

  const notice = await rendered.findByRole('status');

  const text = notice.textContent;
  const user = userEvent.setup();

  await user.click(rendered.getByRole('button', { name: 'Take over' }));

  expect(rendered.router.state.location.pathname).toBe('/computer');

  expect({ text, asked: asked.count }).toStrictEqual({
    text: '!nixie asks you to take over the computer.the shop wants a codeTake over',
    asked: 1,
  });
});
