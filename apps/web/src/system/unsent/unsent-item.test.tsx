import { expect, mock, test } from 'bun:test';
import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { parseUnsentMessage } from './parse-unsent-message.ts';
import type { UnsentEntry, UnsentState } from './types.ts';
import { UnsentItem } from './unsent-item.tsx';

function setupTest() {
  const onSend = mock<(clientActionID: string) => void>();
  const onDiscard = mock<(clientActionID: string) => void>();
  const timer = buildStubTimer();

  timer.advance(7_200_000);

  return {
    onSend,
    onDiscard,
    timer,
    show: (
      state: UnsentState,
      change: Record<string, unknown>,
      entry: Partial<UnsentEntry> = {},
    ) => {
      const message = parseUnsentMessage(
        JSON.stringify({
          clientActionID: 'press-1',
          operation: 'conversation.post',
          text: 'Water the ferns.',
          sessionID: 'session-1',
          writtenAtMs: 0,
          ...change,
        }),
      );

      invariant(message !== null, 'the message parses');

      return renderWithRouter(
        <ul>
          <UnsentItem
            entry={{ message, state, isFromOtherSession: false, isStored: true, ...entry }}
            onDiscard={onDiscard}
            onSend={onSend}
          />
        </ul>,
        { nixie: { ...buildStubNixie({}).nixie, now: timer.now, startTimer: timer.startTimer } },
      );
    },
  };
}

test.each([
  { state: 'sending', change: {}, says: 'Sending…', buttons: [] },
  { state: 'sending', change: { failures: 2 }, says: 'Retrying…', buttons: [] },
  { state: 'sent', change: {}, says: 'Sent', buttons: [] },
  { state: 'waiting', change: {}, says: 'Waiting to send', buttons: ['Retry', 'Discard'] },
  {
    state: 'held',
    change: {},
    says: 'Not sent, written 2 h ago',
    buttons: ['Send', 'Discard'],
  },
  {
    state: 'refused',
    change: { refusal: { kind: 'refused', reason: 'A rule refuses this.' } },
    says: 'Not sent · A rule refuses this.',
    buttons: ['Send', 'Discard'],
  },
  {
    state: 'asked',
    change: { refusal: { kind: 'asked', reason: 'It waits for your approval.' } },
    says: 'Not sent · It waits for your approval. Open Approvals',
    buttons: ['Discard'],
  },
  {
    state: 'maybe-sent',
    change: { refusal: { kind: 'maybe-sent', reason: 'It stopped partway.' } },
    says: 'Maybe sent · It stopped partway.',
    buttons: ['Discard'],
  },
  {
    state: 'files-missing',
    change: { refusal: { kind: 'files-missing', reason: 'Its files are gone.' } },
    says: 'Not sent · Its files are gone.',
    buttons: ['Discard'],
  },
] as const)('it says "$says" and offers $buttons', async (row) => {
  const ctx = setupTest();
  const rendered = ctx.show(row.state, row.change);

  const status = await rendered.findByRole('status');

  expect({
    says: status.textContent,
    buttons: rendered.queryAllByRole('button').map((button) => button.textContent),
  }).toStrictEqual({ says: row.says, buttons: [...row.buttons] });
});

test('it counts down the seconds to the next try of a message that nixie did not answer', async () => {
  const ctx = setupTest();
  const rendered = ctx.show('waiting', { failures: 1, retryAtMs: 7_208_000 });

  const status = await rendered.findByRole('status');

  const first = status.textContent;

  act(() => {
    ctx.timer.advance(3000);
  });

  expect([first, status.textContent]).toStrictEqual([
    'No answer yet · next try in 8 s',
    'No answer yet · next try in 5 s',
  ]);
});

test('it says that nixie may have a message of another session already', async () => {
  const ctx = setupTest();
  const rendered = ctx.show('held', {}, { isFromOtherSession: true });

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent(
    'Not sent from this sign-in, written 2 h ago. nixie may have it already, so look for it first.',
  );
});

test('it says how long ago you wrote an unsent message as time passes', async () => {
  const ctx = setupTest();
  const rendered = ctx.show('held', {});

  const status = await rendered.findByRole('status');

  act(() => {
    ctx.timer.advance(3_600_000);
  });

  expect(status).toHaveTextContent('Not sent, written 3 h ago');
});

test('it says that a message the browser won’t store goes with the page, and names its files', async () => {
  const ctx = setupTest();

  const rendered = ctx.show(
    'waiting',
    { files: [{ name: 'leaf.png', mediaType: 'image/png' }] },
    { isStored: false },
  );

  const warning = await rendered.findByRole('alert');

  expect(warning).toHaveTextContent('it is kept only until you close this page');
  expect(rendered.getByRole('listitem')).toHaveTextContent('With leaf.png.');
});

test('it sends or discards the message you press for', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const rendered = ctx.show('held', {});

  const send = await rendered.findByRole('button', { name: 'Send' });

  await user.click(send);
  await user.click(rendered.getByRole('button', { name: 'Discard' }));

  expect({ sent: ctx.onSend.mock.calls, discarded: ctx.onDiscard.mock.calls }).toStrictEqual({
    sent: [['press-1']],
    discarded: [['press-1']],
  });
});
