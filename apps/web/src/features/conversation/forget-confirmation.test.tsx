import { expect, test } from 'bun:test';
import { renderSignedInMarkup } from '../../system/test-utils/render-signed-in-markup.tsx';
import { ForgetConfirmation } from './forget-confirmation.tsx';

test('it says that older backups keep the text before you forget a message', () => {
  const markup = renderSignedInMarkup(
    <ForgetConfirmation messageID="message-1" onClosed={() => {}} onForgotten={() => {}} />,
  );

  expect(markup).toInclude(
    '<span>Forget this message for good? Its text goes from everywhere nixie keeps it. Backups you&#x27;ve already made keep it until you delete them.</span><button type="button">Forget for good</button>',
  );
});
