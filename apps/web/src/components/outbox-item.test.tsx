import { expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { createFakeClock } from '@zgeoff/testing/clock';
import { render } from '../test-utils/render';
import { OutboxItem } from './outbox-item';

test('it shows a send that tries again after failing as retrying', () => {
  const message = {
    clientMessageId: '4e6a8c0b-2d4f-4a6c-8e0b-3d5f7a9c1e24',
    spans: [],
    text: 'Return the library books.',
    thread: 'conversation',
  };

  const rendered = render(
    <OutboxItem
      entry={{ failures: 2, message, status: 'sending' }}
      onDiscard={() => {}}
      onRetry={() => Promise.resolve()}
    />,
  );

  expect(rendered.getByRole('status')).toHaveTextContent('Retrying…');
});

test('it shows when a failed send tries again on its own, beside the Retry button', () => {
  const message = {
    clientMessageId: '4e6a8c0b-2d4f-4a6c-8e0b-3d5f7a9c1e24',
    spans: [],
    text: 'Return the library books.',
    thread: 'conversation',
  };

  const rendered = render(
    <OutboxItem
      entry={{ failures: 1, message, retryAt: Date.now() + 7500, status: 'failed' }}
      onDiscard={() => {}}
      onRetry={() => Promise.resolve()}
    />,
  );

  expect(rendered.getByRole('status')).toHaveTextContent('Not sent · next try in 8 s');
  expect(rendered.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
});

test('it shows a refused send as not sent with only the Retry button', () => {
  const message = {
    clientMessageId: '4e6a8c0b-2d4f-4a6c-8e0b-3d5f7a9c1e24',
    spans: [],
    text: 'Return the library books.',
    thread: 'conversation',
  };

  const rendered = render(
    <OutboxItem
      entry={{ message, status: 'failed' }}
      onDiscard={() => {}}
      onRetry={() => Promise.resolve()}
    />,
  );

  expect(rendered.getByRole('status')).toHaveTextContent(/^Not sent$/u);

  expect(rendered.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
    'Retry',
  ]);
});

test('it says why an audio file was refused and offers no retry of the same file', () => {
  const message = {
    clientMessageId: '5f7b9d1c-3e5a-4b7d-9f1c-4e6a8b0d2f35',
    spans: [],
    text: 'Listen to this.',
    thread: 'conversation',
  };

  const rendered = render(
    <OutboxItem
      entry={{ audioRefusal: 'too_long', message, status: 'failed' }}
      onDiscard={() => {}}
      onRetry={() => Promise.resolve()}
    />,
  );

  expect(rendered.getByRole('status')).toHaveTextContent('Not sent · an audio file is too long');

  expect(rendered.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
    'Discard',
  ]);
});

test('it lists the name of an audio file a send carries', () => {
  const message = {
    clientMessageId: '4e6a8c0b-2d4f-4a6c-8e0b-3d5f7a9c1e24',
    images: [new File([new Uint8Array([1])], 'song.mp3', { type: 'audio/mpeg' })],
    spans: [],
    text: 'The chorus?',
    thread: 'conversation',
  };

  const rendered = render(
    <OutboxItem
      entry={{ message, status: 'sending' }}
      onDiscard={() => {}}
      onRetry={() => Promise.resolve()}
    />,
  );

  expect(rendered.getByRole('list', { name: 'Audio' })).toHaveTextContent('song.mp3');
});

test('it shows how long a held send has waited by the clock it is given', () => {
  const message = {
    clientMessageId: '4e6a8c0b-2d4f-4a6c-8e0b-3d5f7a9c1e24',
    spans: [],
    text: 'Return the library books.',
    thread: 'conversation',
    writtenAt: '2026-03-14T09:00:00.000Z',
  };

  const clock = createFakeClock({ startMs: Date.parse('2026-03-14T09:12:00.000Z') });

  const rendered = render(
    <OutboxItem
      entry={{ message, status: 'held' }}
      onDiscard={() => {}}
      onRetry={() => Promise.resolve()}
    />,
    { clock },
  );

  expect(rendered.getByRole('status')).toHaveTextContent('Not sent · written 12 min ago');
});

test('it counts down to the next try by the clock it is given', () => {
  const message = {
    clientMessageId: '4e6a8c0b-2d4f-4a6c-8e0b-3d5f7a9c1e24',
    spans: [],
    text: 'Return the library books.',
    thread: 'conversation',
  };

  const clock = createFakeClock({ startMs: 1_900_000_000_000 });

  const rendered = render(
    <OutboxItem
      entry={{ failures: 1, message, retryAt: clock.now() + 7500, status: 'failed' }}
      onDiscard={() => {}}
      onRetry={() => Promise.resolve()}
    />,
    { clock },
  );

  expect(rendered.getByRole('status')).toHaveTextContent('Not sent · next try in 8 s');

  act(() => {
    clock.advance(3000);
  });

  expect(rendered.getByRole('status')).toHaveTextContent('Not sent · next try in 5 s');
});
