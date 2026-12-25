import type { ReactNode } from 'react';
import { useState } from 'react';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import type { WebModule } from '../../../system/modules/types.ts';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import type { StubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import type { LiveEvent, WireEvent } from '../../../system/types.ts';
import { UnsentProvider } from '../../../system/unsent/unsent-provider.tsx';
import { buildConversationModule } from '../build-conversation-module.tsx';
import { Conversation } from '../conversation.tsx';
import { OutboxProvider } from '../outbox-provider.tsx';

export interface RenderConversationOptions {
  readonly linkedMessageID?: string | undefined;
  readonly modules?: readonly WebModule<string>[];
}

// Renders the conversation's page on the stub, with a live stream that has opened.
export function renderConversation(stub: StubNixie, options: RenderConversationOptions = {}) {
  const streams = buildLiveStreams();

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <PageSwitch>
            <Conversation linkedMessageID={options.linkedMessageID} />
          </PageSwitch>
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [buildConversationModule({ useCanListen: () => false }), ...(options.modules ?? [])],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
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
