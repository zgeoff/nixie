import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { TurnTroubleNotice } from './turn-trouble-notice.tsx';

test('it shows nothing while the turns go well', () => {
  const rendered = render(
    <TurnTroubleNotice
      threadID="conversation"
      retryWait={null}
      trouble={{ failedTurnEventID: null, failedSummaries: 0 }}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.container).toBeEmptyDOMElement();
});

test('it says that a failed turn waits for you, and tries again when you press Retry', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'conversation.retry': { kind: 'retrying' } });

  const rendered = render(
    <TurnTroubleNotice
      threadID="conversation"
      retryWait={null}
      trouble={{ failedTurnEventID: 'event-1', failedSummaries: 0 }}
    />,
    { nixie: stub.nixie },
  );

  const alert = rendered.getByRole('alert').textContent;

  await user.click(rendered.getByRole('button', { name: 'Retry' }));

  expect({ alert, calls: stub.calls }).toStrictEqual({
    alert: 'nixie failed to answer. It waits until you retry or send a message.',
    calls: [
      {
        operation: 'conversation.retry',
        clientActionID: expect.any(String),
        input: { threadID: 'conversation' },
      },
    ],
  });
});

test('it offers Retry while a turn waits for its model', () => {
  const rendered = render(
    <TurnTroubleNotice
      threadID="conversation"
      retryWait={{ reason: 'overloaded', nextAtMs: 1_800_000_000_000 }}
      trouble={{ failedTurnEventID: null, failedSummaries: 0 }}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByRole('button', { name: 'Retry' })).toBeEnabled();

  expect(rendered.getByRole('alert')).toHaveTextContent(
    /^nixie failed to answer: the model provider is overloaded\./u,
  );
});

test('it says what a turn waits for, and offers no Retry, while the sandbox host is not ready', () => {
  const rendered = render(
    <TurnTroubleNotice
      threadID="conversation"
      retryWait={{ waitsFor: { kind: 'sandbox-host' } }}
      trouble={{ failedTurnEventID: null, failedSummaries: 0 }}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByRole('alert')).toHaveTextContent(
    'nixie can’t answer yet, because the sandbox host that it reaches the model through isn’t ready. nixie goes on by itself once the host is ready.',
  );

  expect(rendered.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

test('it says so when the retry does not go through', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <TurnTroubleNotice
      threadID="conversation"
      retryWait={null}
      trouble={{ failedTurnEventID: 'event-1', failedSummaries: 0 }}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  await user.click(rendered.getByRole('button', { name: 'Retry' }));

  await expect(rendered.findByText(/^The retry did not go through\./u)).resolves.toHaveAttribute(
    'role',
    'alert',
  );
});

test.each([
  [
    1,
    'nixie failed to summarize the conversation once. You can keep chatting. If summaries keep failing, nixie rebuilds the conversation from recent messages and any previous summary.',
  ],
  [
    3,
    'nixie failed to summarize the conversation 3 times in a row. You can keep chatting. If summaries keep failing, nixie rebuilds the conversation from recent messages and any previous summary.',
  ],
])('it says that the last %p summaries failed', (failedSummaries, text) => {
  const rendered = render(
    <TurnTroubleNotice
      threadID="conversation"
      retryWait={null}
      trouble={{ failedTurnEventID: null, failedSummaries }}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByRole('alert')).toHaveTextContent(text);
});

test.each([
  { name: 'the same ID while the same failed turn shows', next: 'event-1', names: 1 },
  { name: 'a new ID once another turn failed', next: 'event-2', names: 2 },
])('it retries again after no answer under $name', async (row) => {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'conversation.retry': { kind: 'stopped', hasBegun: false } });

  for (const failedTurnEventID of ['event-1', row.next]) {
    const rendered = render(
      <TurnTroubleNotice
        threadID="conversation"
        retryWait={null}
        trouble={{ failedTurnEventID, failedSummaries: 0 }}
      />,
      { nixie: stub.nixie },
    );

    await user.click(rendered.getByRole('button', { name: 'Retry' }));
    await rendered.findByText(/^The retry did not go through\./u);

    rendered.unmount();
  }

  const ids = stub.calls.map((call) => call.clientActionID);

  expect({ presses: ids.length, names: new Set(ids).size }).toStrictEqual({
    presses: 2,
    names: row.names,
  });
});

test('it retries again under the same ID when a reconnect tells of the same wait', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'conversation.retry': { kind: 'stopped', hasBegun: false } });

  for (const nextAtMs of [1_800_000_000_000, 1_800_000_000_000]) {
    const rendered = render(
      <TurnTroubleNotice
        threadID="conversation"
        retryWait={{ reason: 'overloaded', nextAtMs }}
        trouble={{ failedTurnEventID: null, failedSummaries: 0 }}
      />,
      { nixie: stub.nixie },
    );

    await user.click(rendered.getByRole('button', { name: 'Retry' }));
    await rendered.findByText(/^The retry did not go through\./u);

    rendered.unmount();
  }

  const ids = stub.calls.map((call) => call.clientActionID);

  expect({ presses: ids.length, names: new Set(ids).size }).toStrictEqual({ presses: 2, names: 1 });
});

test('it retries the agent of a group that the notice names, in its own thread', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'conversation.retry': { kind: 'retrying' } });

  const rendered = render(
    <TurnTroubleNotice
      agentID="agent-wren"
      agentLabel="Wren"
      retryWait={null}
      threadID="orchard"
      trouble={{ failedTurnEventID: 'event-1', failedSummaries: 0 }}
    />,
    { nixie: stub.nixie },
  );

  const alert = rendered.getByRole('alert').textContent;

  await user.click(rendered.getByRole('button', { name: 'Retry' }));

  expect({ alert, inputs: stub.calls.map((call) => call.input) }).toStrictEqual({
    alert: 'Wren Failed to answer. It waits until you retry or send a message.',
    inputs: [{ threadID: 'orchard', agentID: 'agent-wren' }],
  });
});
