import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { RunForgetOffer } from './run-forget-offer.tsx';

test('it does not let you forget the run while the page catches up', () => {
  const rendered = render(
    <CatchUpContext
      value={{ late: ['conversation.read'], addWait: () => () => {}, isWaiting: true }}
    >
      <RunForgetOffer onClosed={() => {}} run="run-1" />
    </CatchUpContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByRole('button', { name: 'Forget the code run' })).toBeDisabled();
});

test.each([
  {
    title: 'says the run is forgotten',
    value: { kind: 'forgotten', files: 1, erasedEvents: 4, erasedResults: 2 },
    says: 'The code run is forgotten, with its output and files.',
  },
  {
    title: 'says that a quote may stay when a record was damaged',
    value: {
      kind: 'forgotten',
      files: 1,
      erasedEvents: 4,
      erasedResults: 2,
      mayLeaveQuotes: true,
    },
    says: 'The code run is forgotten, with its output and files. One of its records was damaged, so a message that quotes it may stay.',
  },
] as const)('it $title', async (row) => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'code.forget': row.value });

  const rendered = render(<RunForgetOffer onClosed={() => {}} run="run-1" />, {
    nixie: stub.nixie,
  });

  await user.click(rendered.getByRole('button', { name: 'Forget the code run' }));

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent(row.says);
});
