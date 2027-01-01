import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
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
        threadID: 'calls/call-1',
        parentThreadID: 'garden',
        agentID: null,
      },
    }),
  );

  const rendered = ctx.renderAt('/call-transcript/call-1');

  await rendered.findByText('When is the plumber?');

  expect({
    back: rendered.getByRole('link', { name: 'Back to the thread' }).getAttribute('href'),
    asked: ctx.stub.calls[0]?.input,
  }).toStrictEqual({ back: '/threads/garden', asked: { callID: 'call-1' } });
});

test('it says that nixie has no record of a call it does not know', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderAt('/call-transcript/call-9');

  const words = await rendered.findByText('nixie has no record of that call.');

  expect(words).toBeInTheDocument();
});
