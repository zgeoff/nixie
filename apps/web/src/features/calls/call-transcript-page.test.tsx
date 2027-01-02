import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { CallWords } from './call-words.tsx';
import { callsModule } from './calls-module.tsx';
import { CALL_LINE_KEY } from './constants.ts';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';

function setupTest() {
  const stub = buildStubNixie({
    'calls.read': buildMockCallsRead(),
    'threads.read': {
      entries: [
        {
          messageID: 'line-1',
          who: 'user',
          atMs: 5000,
          text: 'When is the plumber?',
          isCut: false,
        },
      ],
      next: null,
    },
  });

  return {
    stub,
    user: userEvent.setup(),

    // Opens an address among the pages of calls, as a link or a reload does.
    renderAt: (path: string) => {
      const root = createRootRoute();

      const router = createRouter({
        history: createMemoryHistory({ initialEntries: [path] }),
        routeTree: root.addChildren(callsModule.routes?.(root) ?? []),
      });

      return render(<RouterProvider router={router} />, {
        nixie: stub.nixie,
        modules: [
          {
            name: 'agents',
            useThreadAgents: () => ({
              agents: [{ agentID: 'agent-sage', name: 'Sage', state: 'active' }],
              isError: false,
              refetch: () => {},
            }),
          },
          { name: 'threads', linkThread: (threadID: string) => `/threads/${threadID}` },
        ],
      });
    },
  };
}

test('it shows what was said on the call, and links back to its thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      asked: {
        state: 'ended',
        endedBy: 'you',
        isHere: false,
        wasLive: true,
        connectionID: null,
        summaryReason: 'Call summaries are off.',
        threadID: 'calls/call-1',
        parentThreadID: 'garden',
        agentID: null,
      },
    }),
  );

  const rendered = ctx.renderAt('/call-transcript/call-1');

  await rendered.findByText('When is the plumber?');

  expect(rendered.getByText('Call summaries are off.')).toBeVisible();

  expect({
    back: rendered.getByRole('link', { name: 'Back to the thread' }).getAttribute('href'),
    asked: ctx.stub.calls[0]?.input,
  }).toStrictEqual({ back: '/threads/garden', asked: { callID: 'call-1' } });
});

test('it forgets one line for good once you confirm, and keeps its place', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      asked: {
        state: 'ended',
        endedBy: 'you',
        isHere: false,
        wasLive: true,
        connectionID: null,
        summaryReason: null,
        threadID: 'calls/call-1',
        parentThreadID: 'garden',
        agentID: null,
      },
    }),
  );

  ctx.stub.updateValue('kernel.forget', { erasedEvents: 1 });

  ctx.stub.updateValue('threads.read', {
    entries: [
      {
        messageID: 'line-1',
        who: 'user',
        atMs: 5000,
        text: 'The shed code is 4417.',
        isCut: false,
      },
      { messageID: 'line-2', who: 'user', atMs: 6000, text: 'When is the plumber?', isCut: false },
    ],
    next: null,
  });

  const rendered = ctx.renderAt('/call-transcript/call-1');

  const said = await rendered.findByText('The shed code is 4417.');

  const line = said.closest('li');

  invariant(line !== null, 'the words sit in a list item');

  await user.click(within(line).getByRole('button', { name: 'Line actions' }));
  await user.click(within(line).getByRole('menuitem', { name: 'Forget' }));
  await user.click(within(line).getByRole('button', { name: 'Forget for good' }));

  await within(line).findByText('— forgotten');

  expect({
    lines: rendered.getAllByRole('listitem').length,
    isOtherKept: rendered.queryByText('When is the plumber?') !== null,
    isSaidGone: rendered.queryByText('The shed code is 4417.') === null,
    presses: ctx.stub.calls.filter((call) => call.clientActionID !== undefined),
  }).toStrictEqual({
    lines: 2,
    isOtherKept: true,
    isSaidGone: true,
    presses: [
      {
        operation: 'kernel.forget',
        input: { subject: { type: 'threads.message', id: 'line-1' } },
        clientActionID: expect.any(String),
      },
    ],
  });
});

test('it offers no Forget on a line that is forgotten already', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      asked: {
        state: 'ended',
        endedBy: 'you',
        isHere: false,
        wasLive: true,
        connectionID: null,
        summaryReason: null,
        threadID: 'calls/call-1',
        parentThreadID: 'garden',
        agentID: null,
      },
    }),
  );

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'line-1', who: 'user', atMs: 5000, text: null, isCut: false }],
    next: null,
  });

  const rendered = ctx.renderAt('/call-transcript/call-1');

  await rendered.findByText('— forgotten');

  expect(rendered.queryAllByRole('button', { name: 'Line actions' })).toStrictEqual([]);
});

test('it says that nixie has no record of a call it does not know', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderAt('/call-transcript/call-9');

  const words = await rendered.findByText('nixie has no record of that call.');

  expect(rendered.getByRole('link', { name: 'Back to Yap' })).toHaveAttribute('href', '/');
  expect(words).toBeInTheDocument();
});

test('it names the agent who spoke on a saved call', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({
      asked: {
        state: 'ended',
        endedBy: 'you',
        isHere: false,
        wasLive: true,
        connectionID: null,
        summaryReason: null,
        threadID: 'calls/market',
        parentThreadID: 'orchard',
        agentID: 'agent-sage',
      },
    }),
  );

  ctx.stub.updateValue('threads.read', {
    entries: [
      {
        messageID: 'line-1',
        who: 'assistant',
        sentBy: { thread: 'calls/market' },
        atMs: 5000,
        text: 'The market opens on Sunday.',
        isCut: false,
      },
    ],
    next: null,
  });

  const rendered = ctx.renderAt('/call-transcript/market');

  const line = await rendered.findByRole('listitem');

  expect(line).toHaveTextContent(/Sage.*The market opens on Sunday\./u);
});

test('it reads a long line only when opened and follows its own cursor', async () => {
  const ctx = setupTest();

  const line = {
    messageID: 'line-1',
    who: 'user',
    atMs: 5000,
    text: 'Please pack',
    isCut: true,
  } as const;

  ctx.stub.updateValue('threads.read', { entries: [line], next: null });

  const rendered = render(
    <CallWords agentName="Sage" threadID="calls/market" isNewestFirst={false} hasEnded />,
    { nixie: ctx.stub.nixie },
  );

  const open = await rendered.findByRole('button', { name: 'Read full line' });

  const before = ctx.stub.calls.length;

  ctx.stub.updateValueByInput('threads.read', (input) =>
    pickField(input, 'after') === 'm17'
      ? {
          entries: [{ ...line, text: ' bread.', isCut: false }],
          next: null,
        }
      : { entries: [{ ...line, text: 'Please pack fresh' }], next: 'm17' },
  );

  await ctx.user.click(open);
  await rendered.findByText('Please pack fresh bread.');

  expect({ before, inputs: ctx.stub.calls.map((call) => call.input) }).toStrictEqual({
    before: 1,
    inputs: [
      { threadID: 'calls/market', limit: 50 },
      { messageID: 'line-1' },
      { messageID: 'line-1', after: 'm17' },
    ],
  });
});

test('it hides the preview when a line has been forgotten since the transcript opened', async () => {
  const ctx = setupTest();

  const line = {
    messageID: 'line-1',
    who: 'user',
    atMs: 5000,
    text: 'Bring the parcel',
    isCut: true,
  } as const;

  ctx.stub.updateValue('threads.read', { entries: [line], next: null });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const transcript = (
    <QueryClientProvider client={client}>
      <CallWords agentName="Sage" threadID="calls/market" isNewestFirst={false} hasEnded />
    </QueryClientProvider>
  );

  const rendered = render(transcript, { nixie: ctx.stub.nixie });

  const open = await rendered.findByRole('button', { name: 'Read full line' });

  ctx.stub.updateValue('threads.read', {
    entries: [{ ...line, text: null, isCut: false }],
    next: null,
  });

  await ctx.user.click(open);
  await rendered.findByText('— forgotten');

  expect(rendered.queryByText('Bring the parcel')).toBeNull();
  expect(rendered.queryByRole('button', { name: 'Line actions' })).toBeNull();

  rendered.rerender(<div />);

  await waitFor(() => {
    expect(client.getQueryData([...CALL_LINE_KEY, line.messageID])).toBeUndefined();
  });

  ctx.stub.updateResult('threads.read', {
    kind: 'failed',
    actionID: 'read-3',
    reason: 'Temporarily unavailable',
  });

  rendered.rerender(transcript);

  await rendered.findByText(/The words did not load/u);

  expect(rendered.queryByText('Bring the parcel')).toBeNull();
  expect(rendered.queryByRole('button', { name: 'Line actions' })).toBeNull();
  expect(rendered.getByText('— forgotten')).toBeInTheDocument();
});

test('it forgets an expanded line and keeps it gone when the transcript cannot reload', async () => {
  const ctx = setupTest();

  const line = {
    messageID: 'line-1',
    who: 'user',
    atMs: 5000,
    text: 'Look for the',
    isCut: true,
  } as const;

  ctx.stub.updateValue('kernel.forget', { erasedEvents: 1 });
  ctx.stub.updateValue('threads.read', { entries: [line], next: null });

  const rendered = render(
    <CallWords agentName="Sage" threadID="calls/fair" isNewestFirst={false} hasEnded />,
    { nixie: ctx.stub.nixie },
  );

  const open = await rendered.findByRole('button', { name: 'Read full line' });

  ctx.stub.updateValue('threads.read', {
    entries: [{ ...line, text: 'Look for the blue stall.', isCut: false }],
    next: null,
  });

  await ctx.user.click(open);
  await rendered.findByText('Look for the blue stall.');

  ctx.stub.updateResult('threads.read', {
    kind: 'failed',
    actionID: 'read-2',
    reason: 'Storage unavailable',
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Line actions' }));
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Forget for good' }));
  await rendered.findByText('— forgotten');
  await rendered.findByText(/The words did not load/u);

  expect(rendered.queryByText(/Look for the/u)).toBeNull();
  expect(rendered.queryByRole('button', { name: 'Read full line' })).toBeNull();
});

test('it keeps the other words visible when a full line fails to load', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'line-1', who: 'user', atMs: 5000, text: 'Please pack', isCut: true },
      { messageID: 'line-2', who: 'user', atMs: 6100, text: 'Bring a basket too.', isCut: false },
    ],
    next: null,
  });

  const rendered = render(
    <CallWords agentName="Sage" threadID="calls/market" isNewestFirst={false} hasEnded />,
    { nixie: ctx.stub.nixie },
  );

  const open = await rendered.findByRole('button', { name: 'Read full line' });

  ctx.stub.updateResult('threads.read', { kind: 'invalid', issues: [] });

  await ctx.user.click(open);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The full line did not load.');
  expect(rendered.getByText('Bring a basket too.')).toBeInTheDocument();
  expect(rendered.getByRole('button', { name: 'Try again' })).toBeEnabled();
});

test('it retries a failed page without losing the earlier words', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'line-1', who: 'user', atMs: 5000, text: 'Bring a basket.', isCut: false },
    ],
    next: '15',
  });

  const rendered = render(
    <CallWords agentName="Sage" threadID="calls/market" isNewestFirst={false} hasEnded />,
    { nixie: ctx.stub.nixie },
  );

  const more = await rendered.findByRole('button', { name: 'Show more' });

  ctx.stub.updateResult('threads.read', { kind: 'invalid', issues: [] });

  await ctx.user.click(more);
  await rendered.findByRole('alert');

  ctx.stub.updateValue('threads.read', {
    entries: [
      { messageID: 'line-2', who: 'user', atMs: 6000, text: 'And a blanket.', isCut: false },
    ],
    next: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Show more' }));
  await rendered.findByText('And a blanket.');

  expect(rendered.getByRole('list')).toHaveTextContent(/Bring a basket\..*And a blanket\./u);

  expect(ctx.stub.calls.at(-1)?.input).toStrictEqual({
    threadID: 'calls/market',
    limit: 50,
    after: '15',
  });
});

test('it still loads earlier words when new speech interrupts the read', async () => {
  const ctx = setupTest();

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const latest = {
    messageID: 'line-2',
    who: 'user',
    atMs: 6000,
    text: 'Bring a blanket.',
    isCut: false,
  } as const;

  ctx.stub.updateValue('threads.read', { entries: [latest], next: '15' });

  const rendered = render(
    <QueryClientProvider client={client}>
      <CallWords agentName="Sage" threadID="calls/market" isNewestFirst hasEnded={false} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const more = await rendered.findByRole('button', { name: 'Show earlier words' });

  const gate = ctx.stub.hold('threads.read');

  await ctx.user.click(more);

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(2);
  });

  ctx.stub.release('threads.read');

  ctx.stub.updateValueByInput('threads.read', (input) =>
    pickField(input, 'after') === '16'
      ? { entries: [latest], next: '15' }
      : {
          entries: [{ ...latest, messageID: 'line-3', text: 'Bring a tent.', atMs: 7000 }],
          next: '16',
        },
  );

  await act(async () => {
    await readAgain(client, buildOperationKey('threads.read'));

    gate.resolve();
  });

  await rendered.findByText('Bring a tent.');
  await rendered.findByText('Bring a blanket.');

  expect(ctx.stub.calls.map((call) => pickField(call.input, 'after'))).toStrictEqual([
    undefined,
    '15',
    undefined,
    '16',
  ]);
});

test('it leaves a failed page for you to retry when the next words arrive', async () => {
  const ctx = setupTest();

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const latest = {
    messageID: 'line-2',
    who: 'user',
    atMs: 6000,
    text: 'Pack the kettle.',
    isCut: false,
  } as const;

  ctx.stub.updateValue('threads.read', { entries: [latest], next: '15' });

  const rendered = render(
    <QueryClientProvider client={client}>
      <CallWords agentName="Sage" threadID="calls/market" isNewestFirst hasEnded={false} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const more = await rendered.findByRole('button', { name: 'Show earlier words' });

  ctx.stub.updateResult('threads.read', { kind: 'invalid', issues: [] });

  await ctx.user.click(more);
  await rendered.findByRole('alert');

  ctx.stub.updateValue('threads.read', {
    entries: [{ ...latest, messageID: 'line-3', text: 'Pack the tea.' }],
    next: '16',
  });

  await act(async () => {
    await readAgain(client, buildOperationKey('threads.read'));
  });

  await rendered.findByText('Pack the tea.');

  expect(ctx.stub.calls.map((call) => pickField(call.input, 'after'))).toStrictEqual([
    undefined,
    '15',
    undefined,
  ]);
});
