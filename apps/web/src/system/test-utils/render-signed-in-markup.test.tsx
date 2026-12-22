import { expect, test } from 'bun:test';
import { QuestionLaterMenu } from '../questions/question-later-menu.tsx';
import { renderSignedInMarkup } from './render-signed-in-markup.tsx';

test('it renders a component that reads the nixie client and queries it', () => {
  const markup = renderSignedInMarkup(
    <QuestionLaterMenu deadlineMs={null} isDisabled={false} label="Later" onLater={() => {}} />,
  );

  expect(markup).toBe('<button type="button" name="later">Later</button>');
});
