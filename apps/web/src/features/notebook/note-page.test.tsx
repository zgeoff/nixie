import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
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

  await waitFor(() => {
    expect(within(asked).getByRole('button', { name: 'Forget for good' })).toBeEnabled();
  });

  expect(asked.textContent).toBe(
    "Forget this note for good at version 1? It goes with all its versions and links. Other text that repeats it stays, such as replies, memories, notes and summaries. The model provider keeps anything nixie already sent it. Backups you've already made keep it until you delete them.Forget for goodKeep",
  );

  expect(stub.calls.map((call) => call.operation)).not.toContain('notebook.forget');
});

test('it says why a note that changed was not forgotten, and reads it again', async () => {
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

  stub.updateResult('notebook.forget', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', version: 2 },
    sentence: 'The note changed to version 2 since it was read, so nothing was forgotten.',
  });

  const rendered = renderWithRouter(<NotePage noteID="note-1" />, { nixie: stub.nixie });

  const forget = await rendered.findByRole('button', { name: 'Forget this note' });

  await user.click(forget);
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const alert = await rendered.findByRole('alert');

  const reads = stub.calls.filter((call) => call.operation === 'notebook.read');

  expect(alert).toHaveTextContent(/The note changed to version 2/u);
  expect(reads.length).toBeGreaterThan(1);
});

test("it shows each module's line once a note is forgotten, and not before", async () => {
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
    'notebook.forget': { kind: 'forgotten' },
  });

  const rendered = renderWithRouter(<NotePage noteID="note-1" />, {
    nixie: stub.nixie,
    modules: [{ name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> }],
  });

  const forget = await rendered.findByRole('button', { name: 'Forget this note' });

  await user.click(forget);

  const early = rendered.queryByText('The shed keeps a copy for a week.');

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const line = await rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it says a message that quotes the forgotten note may stay when a record of it was damaged', async () => {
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
    'notebook.forget': { kind: 'forgotten', mayLeaveQuotes: true },
  });

  const rendered = renderWithRouter(<NotePage noteID="note-1" />, { nixie: stub.nixie });

  const forget = await rendered.findByRole('button', { name: 'Forget this note' });

  await user.click(forget);
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent(
    'The note is forgotten. One of its records was damaged, so a message that quotes it may stay.',
  );
});
