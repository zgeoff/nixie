import { screenMessage } from '@heynixie/screen-page';
import type { ScreenMessage } from '@heynixie/screen-page';
import type { ServedScreens } from '@heynixie/screens';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { StoryScreen } from './types.ts';

// Holds a screen open as its page does, until it is closed.
export function followStoryScreen(
  view: ServedScreens['view'],
  sessionID: string,
  screenID: string,
): StoryScreen {
  const received: ScreenMessage[] = [];

  const handlers = view.open(
    { screenID },
    {
      sessionID,
      send: (data) => {
        const message: unknown = JSON.parse(String(data));

        received.push(screenMessage.parse(message));

        return true;
      },
      readWaitingBytes: () => 0,
      close: () => {},
    },
  );

  return {
    readShownID: (name) =>
      waitFor(() => {
        const scene = received.findLast((message) => message.kind === 'scene')?.scene;
        const page = scene?.layout?.regions.find((region) => region.region === name)?.page;

        invariant(page !== undefined && page !== null, 'the region shows no page yet');

        return page.shownID;
      }),
    close: handlers.closed,
  };
}
