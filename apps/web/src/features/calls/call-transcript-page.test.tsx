import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { callsModule } from './calls-module.tsx';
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

    // Opens an address among the pages of calls, as a link or a reload does.
    renderAt: (path: string) => {
      const root = createRootRoute();

      const router = createRouter({
        history: createMemoryHistory({ initialEntries: [path] }),
        routeTree: root.addChildren(callsModule.routes?.(root) ?? []),
      });

      return render(<RouterProvider router={router} />, {
        nixie: stub.nixie,
        modules: [{ name: 'threads', linkThread: (threadID: string) => `/threads/${threadID}` }],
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

  await user.click(within(line).getByRole('button', { name: 'Forget' }));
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

  expect(rendered.queryAllByRole('button', { name: 'Forget' })).toStrictEqual([]);
});

test('it says that nixie has no record of a call it does not know', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderAt('/call-transcript/call-9');

  const words = await rendered.findByText('nixie has no record of that call.');

  expect(words).toBeInTheDocument();
});
