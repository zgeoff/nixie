import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { NotePage } from './note-page.tsx';

test('it says that older backups keep the text when you ask to forget a note, before you confirm', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'notebook.read': {
      kind: 'found',
      note: {
        noteID: 'note-1',
        shortID: 'n1',
        title: 'Spare key',
        body: 'It is under the blue pot.',
        tags: [],
        state: 'active',
        version: 1,
        isPrivate: false,
        createdAtMs: 1_800_000_000_000,
        editedAtMs: 1_800_000_000_000,
        retiredAtMs: null,
        links: [],
        linkedFrom: [],
      },
    },
    'notebook.versions': { kind: 'found', versions: [] },
  });

  const rendered = renderWithRouter(<NotePage noteID="note-1" />, { nixie: stub.nixie });

  const forget = await rendered.findByRole('button', { name: 'Forget this note' });

  await user.click(forget);

  const asked = rendered.getByRole('group', { name: 'Forget this note' });

  expect({
    words: asked.textContent,
    calls: stub.calls.map((call) => call.operation),
  }).toStrictEqual({
    words:
      "Forget this note for good at version 1? It goes with all its versions and links. Backups you've already made keep it until you delete them.Forget for goodKeep",
    calls: expect.not.arrayContaining(['notebook.forget']),
  });
});
