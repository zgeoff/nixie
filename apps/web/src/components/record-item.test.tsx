import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, getResponse, http } from 'msw';
import { handlers } from '../mocks/handlers';
import { server } from '../mocks/server';
import { store } from '../mocks/store';
import { toLogRecord } from '../mocks/to-log-record';
import { buildMockLogRecord } from '../test-utils/build-mock-log-record';
import { createDeviceSession } from '../test-utils/create-device-session';
import { render } from '../test-utils/render';
import { RecordItem } from './record-item';

test('it shows your message as typed with the control that forgets it', () => {
  const rendered = render(
    <RecordItem
      record={buildMockLogRecord({
        kind: 'owner_message',
        message: { text: 'The shed code is 4417.' },
      })}
    />,
  );

  expect(rendered.getByRole('listitem')).toHaveTextContent('You The shed code is 4417.Forget');
});

test('it shows the images of your message, each read from the API', async () => {
  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: {
      images: [
        { data: 'iVBORw==', mediaType: 'image/png' },
        { data: '/9j/4A==', mediaType: 'image/jpeg' },
      ],
      text: 'Which tile?',
    },
    thread: 'conversation',
  });

  const rendered = render(<RecordItem record={toLogRecord(stored)} />);

  const images = await rendered.findAllByRole('img');

  expect(images.map((image) => image.getAttribute('alt'))).toStrictEqual(['Image 1', 'Image 2']);

  expect(images).toSatisfyAll(
    (image: Element) => image.getAttribute('src')?.startsWith('blob:') === true,
  );
});

test('it shows an image the API no longer holds as unavailable', async () => {
  await createDeviceSession();

  const rendered = render(
    <RecordItem
      record={buildMockLogRecord({
        kind: 'owner_message',
        message: { images: [{ mediaType: 'image/png' }], text: 'Which tile?' },
        sequence: 404,
        thread: 'conversation',
      })}
    />,
  );

  const gap = await rendered.findByText('Image unavailable');

  expect(gap).toBeInTheDocument();
});

test('it shows nothing for a message whose text is shredded', () => {
  const rendered = render(<RecordItem record={buildMockLogRecord({ kind: 'owner_message' })} />);

  expect(rendered.container).toBeEmptyDOMElement();
});

test('it offers no forget for a message of a kind the API cannot forget', () => {
  const rendered = render(
    <RecordItem
      record={buildMockLogRecord({ kind: 'assistant_message', message: { text: 'Hello.' } })}
    />,
  );

  expect(rendered.queryByRole('button')).toBeNull();
});

test('it shows the message as removed as soon as your forget succeeds', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'model.reply',
    message: { text: 'Your shed code is 4417.' },
  });

  const rendered = render(<RecordItem record={toLogRecord(stored)} />);

  await user.click(rendered.getByRole('button', { name: 'Forget' }));

  const target = await rendered.findByRole('button', { name: 'Forget for good' });

  await user.click(target);

  await waitFor(() => {
    expect(rendered.getByRole('listitem').textContent).toBe(
      'nixie — removedKey backups: off. nixie stages no backup, so a backup copied before the forget still holds the record.',
    );
  });
});

test('it shows the key backup state in place of the control once your forget succeeds', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  const rendered = render(<RecordItem record={toLogRecord(stored)} />);

  await user.click(rendered.getByRole('button', { name: 'Forget' }));

  const confirm = await rendered.findByRole('button', { name: 'Forget for good' });

  await user.click(confirm);

  const line = await rendered.findByText(/^Key backups: off\./u);

  expect(line).toHaveTextContent('Key backups: off.');
  expect(rendered.queryByRole('button')).toBeNull();
});

test.each([
  ['owner_message' as const, 'You — removed'],
  ['model.reply' as const, 'nixie — removed'],
])('it shows a removed %s as removed, with no text and no forget control', (kind, line) => {
  const rendered = render(
    <RecordItem record={buildMockLogRecord({ isRemoved: true, kind, sequence: 12 })} />,
  );

  expect(rendered.getByRole('listitem')).toHaveTextContent(line);
  expect(rendered.getByRole('listitem').textContent).toBe(line);
});

test('it shows a message that fails to decrypt as nothing', () => {
  const rendered = render(
    <RecordItem record={buildMockLogRecord({ kind: 'owner_message', sequence: 13 })} />,
  );

  expect(rendered.queryByRole('listitem')).toBeNull();
});

test('it shows what the forget removes, and only then its confirm', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  await store.moments.create({ firstSequence: stored.sequence, lastSequence: stored.sequence });

  const gate = Promise.withResolvers<void>();

  server.use(
    http.post('*/rpc/conversation/previewForget', async (call) => {
      await gate.promise;

      return getResponse(handlers, call.request);
    }),
  );

  const rendered = render(<RecordItem record={toLogRecord(stored)} />);

  await user.click(rendered.getByRole('button', { name: 'Forget' }));

  const before = rendered.queryByRole('button', { name: 'Forget for good' });

  gate.resolve();

  await rendered.findByText('It is part of 1 moment. Each keeps its place and loses this text.');

  expect(before).toBeNull();
  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeEnabled();
});

test('it shows an error and no confirm when the preview of a forget fails', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const stored = await store.records.create({
    kind: 'owner_message',
    message: { text: 'The shed code is 4417.' },
  });

  server.use(
    http.post('*/rpc/conversation/previewForget', () =>
      HttpResponse.json({ code: 'INTERNAL_SERVER_ERROR' }, { status: 500 }),
    ),
  );

  const rendered = render(<RecordItem record={toLogRecord(stored)} />);

  await user.click(rendered.getByRole('button', { name: 'Forget' }));
  await rendered.findByRole('alert');

  expect(rendered.queryByRole('button', { name: 'Forget for good' })).toBeNull();
});

test('it mutes a voided reply and labels it with the cause of the failed step', () => {
  const rendered = render(
    <RecordItem
      cause="Claude is overloaded"
      record={buildMockLogRecord({
        kind: 'model.reply',
        message: { isVoided: true, text: 'A draft.', voidReason: 'attempt_failed' },
      })}
    />,
  );

  expect(rendered.getByRole('listitem')).toHaveTextContent(
    'nixie Not sent: this attempt failed, and Nix tried again (Claude is overloaded)A draft.Forget',
  );
});

test('it labels a reply that a void names for a silent turn as not sent only', () => {
  const rendered = render(
    <RecordItem
      record={buildMockLogRecord({
        kind: 'model.reply',
        message: { isVoided: true, text: 'A draft.', voidReason: 'silent' },
      })}
    />,
  );

  expect(rendered.getByText('Not sent')).toBeVisible();
});

test('it shows a reply that no void names without a label', () => {
  const rendered = render(
    <RecordItem
      record={buildMockLogRecord({ kind: 'model.reply', message: { text: 'A reply.' } })}
    />,
  );

  expect(rendered.queryByText(/Not sent/u)).toBeNull();
});

test('it shows the name and length of the audio file of your message', () => {
  const rendered = render(
    <RecordItem
      record={buildMockLogRecord({
        kind: 'owner_message',
        message: {
          audio: [
            { mediaType: 'audio/mpeg', bytes: 3_400_000, durationSeconds: 214, name: 'song.mp3' },
          ],
          text: 'The chorus?',
        },
      })}
    />,
  );

  expect(rendered.getByRole('list', { name: 'Audio' })).toHaveTextContent('song.mp3 · 3:34');
});
