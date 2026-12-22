import { expect, test } from 'bun:test';
import { renderSignedInMarkup } from '../../system/test-utils/render-signed-in-markup.tsx';
import { RunForgetOffer } from './run-forget-offer.tsx';

test('it says that older backups keep the text before you forget a code run', () => {
  const markup = renderSignedInMarkup(<RunForgetOffer onClosed={() => {}} run="run-1" />);

  expect(markup).toInclude(
    '<span>A code run sent this message. Forget the run as well? Its output, its files and every message that sent one go for good. Backups you&#x27;ve already made keep it until you delete them.</span><button type="button">Forget the code run</button>',
  );
});
