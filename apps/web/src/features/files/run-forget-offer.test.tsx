import { expect, test } from 'bun:test';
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
