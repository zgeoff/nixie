import { expect, test } from 'bun:test';
import { renderSignedInMarkup } from '../../system/test-utils/render-signed-in-markup.tsx';
import { NoteForgetConfirmation } from './note-forget-confirmation.tsx';

test('it says that older backups keep the text before you forget a note', () => {
  const markup = renderSignedInMarkup(
    <NoteForgetConfirmation
      noteID="note-1"
      onClosed={() => {}}
      onForgotten={() => {}}
      version={2}
    />,
  );

  expect(markup).toInclude(
    '<span>Forget this note for good at version 2? It goes with all its versions and links. Backups you&#x27;ve already made keep it until you delete them.</span><button type="button">Forget for good</button>',
  );
});
