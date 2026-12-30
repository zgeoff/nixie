import type { ReactNode } from 'react';
import { useState } from 'react';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import type { WebModule } from '../../../system/modules/types.ts';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import type { LiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import type { StubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { LiveEvent, NixieClient, WireEvent } from '../../../system/types.ts';
import { UnsentProvider } from '../../../system/unsent/unsent-provider.tsx';
import { conversationModule } from '../conversation-module.tsx';
import { ConversationProvider } from '../conversation-provider.tsx';
import { ThreadPage } from '../threads/thread-page.tsx';
import { threadsModule } from '../threads/threads-module.tsx';

export interface RenderConversationOptions {
  // the main conversation's when left out
  readonly threadID?: string;
  readonly linkedMessageID?: string | undefined;
  readonly modules?: readonly WebModule<string>[];

  // for a test that fails a stream or opens a second one
  readonly streams?: LiveStreams;
  readonly nixie?: Partial<NixieClient>;
}

// Renders the conversation's page on the stub, with a live stream that has opened.
export function renderConversation(stub: StubNixie, options: RenderConversationOptions = {}) {
  const streams = options.streams ?? buildLiveStreams();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ConversationProvider>
          <PageSwitch>
            <ThreadPage
              linkedMessageID={options.linkedMessageID}
              threadID={options.threadID ?? CONVERSATION_THREAD_ID}
            />
          </PageSwitch>
        </ConversationProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule, threadsModule, ...(options.modules ?? [])],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        ...options.nixie,
      },
    },
  );

  const push = (event: LiveEvent): void => {
    streams.opened[0]?.push(event);
  };

  return {
    rendered,
    open: () => {
      push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });
    },
    preview: (preview: Extract<LiveEvent, { kind: 'preview' }>['preview']) => {
      push({ kind: 'preview', preview });
    },
    tell: (event: WireEvent) => {
      push({ kind: 'event', event });
    },
  };
}

interface PageSwitchProps {
  readonly children: ReactNode;
}

// Leaves the page on one press and comes back on the next, as the app's menu does.
function PageSwitch(props: PageSwitchProps): ReactNode {
  const [isAway, setAway] = useState(false);

  return (
    <>
      <button
        onClick={() => {
          setAway(!isAway);
        }}
        type="button"
      >
        Another page
      </button>
      {isAway ? null : props.children}
    </>
  );
}
