import { expect, test } from 'bun:test';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { NoteForgetConfirmation } from './note-forget-confirmation.tsx';

test('it lets you keep a note but not forget it while the page catches up', () => {
  const rendered = render(
    <CatchUpContext value={{ late: ['notebook.read'], addWait: () => () => {}, isWaiting: true }}>
      <NoteForgetConfirmation
        asked={null}
        newestVersion={null}
        noteID="note-1"
        onClosed={() => {}}
        onForgotten={() => {}}
      />
    </CatchUpContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
  expect(rendered.getByRole('button', { name: 'Keep' })).toBeEnabled();
});

test('it says which feature it could not check, and still offers to forget the note', async () => {
  const rendered = render(
    <NoteForgetConfirmation
      asked={null}
      newestVersion={null}
      noteID="note-1"
      onClosed={() => {}}
      onForgotten={() => {}}
    />,
    {
      nixie: buildStubNixie({}).nixie,
      modules: [
        { name: 'seeds', describeForget: () => Promise.reject(new Error('the shed is locked')) },
      ],
    },
  );

  const note = await rendered.findByText(/nixie couldn't check seeds/u);

  expect(note).toHaveTextContent('You can still forget it.');
  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeEnabled();
});
