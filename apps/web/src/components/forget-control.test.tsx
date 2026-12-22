import { expect, mock, test } from 'bun:test';
import { focusManager } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { createDeviceSession } from '../test-utils/create-device-session';
import { mockViewStore } from '../test-utils/mocks/mock-view-store';
import { server } from '../test-utils/mocks/server';
import { store } from '../test-utils/mocks/store';
import { render } from '../test-utils/render';
import { ForgetControl } from './forget-control';
import { SentFile } from './sent-file';

function setupTest() {
  return { user: userEvent.setup() };
}

test('it forgets the message only once you confirm', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const onForgotten = mock<() => void>();
  const onOpenChange = mock<(isOpen: boolean) => void>();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  const rendered = render(
    <ForgetControl
      hasText
      onForgotten={onForgotten}
      onOpenChange={onOpenChange}
      kind="owner_message"
      label="Forget"
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  const asked = store.records.findFirst((query) => query.where({ sequence: stored.sequence }));

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect(onForgotten).toHaveBeenCalledOnce();
  });

  expect(asked?.message?.text).toBe('The shed code is 4417.');
  expect(onOpenChange.mock.calls).toStrictEqual([[true], [false]]);

  expect(store.records.findFirst((query) => query.where({ sequence: stored.sequence }))).toSatisfy(
    (record: unknown) => typeof record === 'object' && record !== null && !('message' in record),
  );
});

test('it says the model provider keeps what nixie already sent it', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  const rendered = render(
    <ForgetControl
      hasText
      onForgotten={mock<() => void>()}
      onOpenChange={mock<(isOpen: boolean) => void>()}
      kind="owner_message"
      label="Forget"
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  const line = await rendered.findByText(
    'The model provider keeps anything nixie already sent it.',
  );

  expect(line).toBeVisible();
});

test('it asks to forget a reply by its name', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const stored = await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });

  const rendered = render(
    <ForgetControl
      hasText
      kind="model.reply"
      label="Forget"
      onForgotten={() => {}}
      onOpenChange={() => {}}
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  expect(rendered.getByRole('group', { name: 'Forget this reply' })).toBeVisible();
});

test('it keeps the message when you choose to keep it', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const onForgotten = mock<() => void>();
  const onOpenChange = mock<(isOpen: boolean) => void>();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  const rendered = render(
    <ForgetControl
      hasText
      onForgotten={onForgotten}
      onOpenChange={onOpenChange}
      kind="owner_message"
      label="Forget"
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Keep' }));

  const kept = store.records.findFirst((query) => query.where({ sequence: stored.sequence }));

  expect(rendered.getByRole('button', { name: 'Forget' })).toBeVisible();
  expect(kept?.message?.text).toBe('The shed code is 4417.');
  expect(onOpenChange.mock.calls).toStrictEqual([[true], [false]]);
  expect(onForgotten).not.toHaveBeenCalled();
});

test('it shows no control for a message with no text and no forget of its own', () => {
  const rendered = render(
    <ForgetControl
      hasText={false}
      kind="owner_message"
      label="Forget"
      onForgotten={() => {}}
      onOpenChange={() => {}}
      sequence={1}
      thread="conversation"
    />,
  );

  expect(rendered.container).toBeEmptyDOMElement();
});

test('it says so when the forget fails', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const onForgotten = mock<() => void>();
  const onOpenChange = mock<(isOpen: boolean) => void>();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  server.use(
    http.post('*/rpc/conversation/forget', () =>
      HttpResponse.json({ code: 'INTERNAL_SERVER_ERROR' }, { status: 500 }),
    ),
  );

  const rendered = render(
    <ForgetControl
      hasText
      kind="owner_message"
      label="Forget"
      onForgotten={onForgotten}
      onOpenChange={onOpenChange}
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  const target = await rendered.findByRole('button', { name: 'Forget for good' });

  await ctx.user.click(target);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The forget did not finish. Try again.');
  expect(onForgotten).not.toHaveBeenCalled();
  expect(onOpenChange.mock.calls).toStrictEqual([[true]]);
});

test('it shows what the forget removes before the confirm, and forgets nothing until you confirm', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  await store.moments.create({ firstSequence: stored.sequence, lastSequence: stored.sequence });
  await store.moments.create({ firstSequence: stored.sequence, lastSequence: stored.sequence });

  await store.memoryItems.create({
    versions: [
      {
        evidence: { end: 5, sequence: stored.sequence, start: 0 },
        text: 'The shed code is on the key ring',
      },
    ],
  });

  const rendered = render(
    <ForgetControl
      hasText
      kind="owner_message"
      label="Forget"
      onForgotten={() => {}}
      onOpenChange={() => {}}
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  const items = await rendered.findByRole('list', { name: 'Memory items that quote it' });

  const group = rendered.getByRole('group', { name: 'Forget this message' });

  expect(group).toHaveTextContent('It is part of 2 moments.');
  expect(items).toHaveTextContent('The shed code is on the key ring');

  expect(group).toHaveTextContent(
    "These memories stay, but lose their edit history, their quotes of this message, and any suggested changes you haven't answered.",
  );

  expect(
    store.records.findFirst((query) => query.where({ sequence: stored.sequence }))?.message?.text,
  ).toBe('The shed code is 4417.');
});

test('it lists the active notes that link to the record, with a private note unnamed', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  await mockViewStore.notes.create({
    versions: [{ at: new Date(), title: 'Shed notes', body: 'The code.' }],
    links: [{ kind: 'event', target: String(stored.sequence), type: 'cites', reason: null }],
  });

  await mockViewStore.notes.create({
    isPrivate: true,
    versions: [{ at: new Date(), title: 'Secret diary', body: 'The code.' }],
    links: [{ kind: 'event', target: String(stored.sequence), type: 'cites', reason: null }],
  });

  await mockViewStore.notes.create({
    versions: [{ at: new Date(), title: 'Unrelated', body: 'Nothing.' }],
  });

  const rendered = render(
    <ForgetControl
      hasText
      kind="owner_message"
      label="Forget"
      onForgotten={() => {}}
      onOpenChange={() => {}}
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  const notes = await rendered.findByRole('list', { name: 'Notes that link to it' });

  expect(notes.textContent).toBe('Shed notesA private note');
  expect(rendered.getByText(/2 notes link to it and keep their own text/u)).toBeVisible();
  expect(rendered.queryByText(/Secret diary/u)).toBeNull();
});

test('it words no memory sentence when no memory item quotes the record', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'model.reply',
    message: { text: 'Noted.' },
  });

  const rendered = render(
    <ForgetControl
      hasText
      kind="model.reply"
      label="Forget"
      onForgotten={() => {}}
      onOpenChange={() => {}}
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  const group = await rendered.findByRole('group', { name: 'Forget this reply' });

  await rendered.findByText('No memory item quotes it.');

  expect(group).not.toHaveTextContent('These memories stay');
});

test('it shows an error in place of the confirm when the preview fails, and never forgets', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const forgotten = mock<() => void>();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  server.use(
    http.post('*/rpc/conversation/previewForget', () =>
      HttpResponse.json({ code: 'INTERNAL_SERVER_ERROR' }, { status: 500 }),
    ),
    http.post('*/rpc/conversation/forget', () => {
      forgotten();

      return HttpResponse.json({ code: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
    }),
  );

  const rendered = render(
    <ForgetControl
      hasText
      kind="owner_message"
      label="Forget"
      onForgotten={() => {}}
      onOpenChange={() => {}}
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The forget could not read what it removes.');
  expect(rendered.queryByRole('button')).toBeNull();
  expect(forgotten).not.toHaveBeenCalled();
});

test('it keeps the confirm hidden after a failed preview when the window regains focus', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const previews = mock<() => void>();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  server.use(
    http.post('*/rpc/conversation/previewForget', () => {
      previews();

      return HttpResponse.json({ code: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
    }),
  );

  const rendered = render(
    <ForgetControl
      hasText
      kind="owner_message"
      label="Forget"
      onForgotten={() => {}}
      onOpenChange={() => {}}
      sequence={stored.sequence}
      thread={stored.thread}
    />,
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));
  await rendered.findByRole('alert');

  try {
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);

      await Promise.resolve();
    });

    expect(rendered.queryByText('Reading what the forget removes…')).toBeNull();
    expect(previews).toHaveBeenCalledTimes(1);
    expect(rendered.getByRole('alert')).toBeInTheDocument();
    expect(rendered.queryByRole('button')).toBeNull();
  } finally {
    focusManager.setFocused(undefined);
  }
});

test('it shows a sent image as forgotten once a forget makes its file unreadable', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const file = await store.files.create({
    file: 'p3n8x2c7ke',
    name: 'revenue.png',
    mediaType: 'image/png',
    data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toBase64(),
  });

  const stored = await store.records.create({
    kind: 'tool_result',
    message: { text: 'Sent revenue.png.' },
  });

  const rendered = render(
    <>
      <ForgetControl
        hasText
        onForgotten={mock<() => void>()}
        onOpenChange={mock<(isOpen: boolean) => void>()}
        kind="tool_result"
        label="Forget"
        sequence={stored.sequence}
        thread={stored.thread}
      />
      <SentFile
        file={{
          callID: 'call-1',
          file: 'p3n8x2c7ke',
          name: 'revenue.png',
          bytes: 48_213,
          mediaType: 'image/png',
        }}
      />
    </>,
  );

  await rendered.findByRole('img', { name: 'revenue.png' });

  await store.files.update(file, {
    data: (draft) => {
      draft.isForgotten = true;
    },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  const confirm = await rendered.findByRole('button', { name: 'Forget for good' });

  await ctx.user.click(confirm);

  const note = await rendered.findByText('revenue.png · 47.1 KiB · Forgotten');

  expect(note).toBeVisible();
  expect(rendered.queryAllByRole('img')).toStrictEqual([]);
});
