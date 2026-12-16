import { expect, test } from 'bun:test';
import { Activity } from 'react';
import { buildBrowserClient } from '../client/build-browser-client';
import { Conversation } from '../components/conversation';
import { MemoryView } from '../components/memory-view';
import { ConversationPageSize } from '../test-utils/conversation-page-size';
import { createDeviceSession } from '../test-utils/create-device-session';
import { store } from '../test-utils/mocks/store';
import { render } from '../test-utils/render';
import { sendTestRequest } from '../test-utils/send-test-request';

test('it shows no forgotten text when you come back to the conversation from the memory view', async () => {
  await createDeviceSession();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  const rendered = render(<Conversation thread="conversation" />);

  await rendered.findByText('The shed code is 4417.');

  await buildBrowserClient(sendTestRequest).conversation.forget({
    clientActionID: '3c9a1e7f-5b2d-4f8a-a6c4-0e1d2b3f4a5c',
    sequence: message.sequence,
    thread: 'conversation',
  });

  rendered.rerender(<MemoryView />);
  rendered.rerender(<Conversation thread="conversation" />);

  expect(rendered.container).not.toHaveTextContent('The shed code is 4417.');
});

test('it reads a fresh page without the forgotten text when you come back', async () => {
  await createDeviceSession();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  const rendered = render(<Conversation thread="conversation" />);

  await rendered.findByText('The shed code is 4417.');

  await buildBrowserClient(sendTestRequest).conversation.forget({
    clientActionID: '3c9a1e7f-5b2d-4f8a-a6c4-0e1d2b3f4a5c',
    sequence: message.sequence,
    thread: 'conversation',
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted, and forgotten.' } });

  rendered.rerender(<MemoryView />);
  rendered.rerender(<Conversation thread="conversation" />);

  const reply = await rendered.findByText('Noted, and forgotten.');

  expect(reply).toBeVisible();

  expect(rendered.getByRole('list', { name: 'Conversation' })).toHaveTextContent(
    /^You — removednixie Noted/u,
  );
});

// A hidden Activity stops the view's effects and keeps the view, as React's StrictMode does once
// at mount.
test('it keeps the page it shows when its effects stop and start again in place', async () => {
  await createDeviceSession();

  await store.records.create({ kind: 'owner_message', message: { text: 'Is the kettle on?' } });

  const rendered = render(
    <Activity mode="visible">
      <ConversationPageSize label="first" />
    </Activity>,
  );

  await rendered.findByText('first: 1 records');

  rendered.rerender(
    <Activity mode="hidden">
      <ConversationPageSize label="first" />
    </Activity>,
  );

  await store.records.create({ kind: 'owner_message', message: { text: 'The tea is ready.' } });

  rendered.rerender(
    <Activity mode="visible">
      <ConversationPageSize label="first" />
    </Activity>,
  );

  const first = await rendered.findByText('first: 1 records');

  expect(first).toBeVisible();
});

test('it reads the page of the thread that the view moves to', async () => {
  await createDeviceSession();

  await Promise.all([
    store.records.create({ kind: 'owner_message', message: { text: 'Is the kettle on?' } }),
    store.records.create({
      kind: 'owner_message',
      message: { text: 'Water the tomatoes at six.' },
      thread: 'task:garden',
    }),
  ]);

  const rendered = render(<Conversation thread="conversation" />);

  await rendered.findByText('Is the kettle on?');

  rendered.rerender(<Conversation thread="task:garden" />);

  await rendered.findByText('Water the tomatoes at six.');

  expect(rendered.container).not.toHaveTextContent('Is the kettle on?');
});

test('it keeps the newer page that another view read while this one was hidden', async () => {
  await createDeviceSession();

  await store.records.create({ kind: 'owner_message', message: { text: 'Is the kettle on?' } });

  const rendered = render(
    <Activity mode="visible">
      <ConversationPageSize label="first" />
    </Activity>,
  );

  await rendered.findByText('first: 1 records');
  await store.records.create({ kind: 'owner_message', message: { text: 'The tea is ready.' } });

  rendered.rerender(
    <>
      <Activity mode="hidden">
        <ConversationPageSize label="first" />
      </Activity>
      <ConversationPageSize label="second" />
    </>,
  );

  await rendered.findByText('second: 2 records');

  rendered.rerender(
    <>
      <Activity mode="visible">
        <ConversationPageSize label="first" />
      </Activity>
      <ConversationPageSize label="second" />
    </>,
  );

  const first = await rendered.findByText('first: 2 records');

  expect(first).toBeVisible();
});
