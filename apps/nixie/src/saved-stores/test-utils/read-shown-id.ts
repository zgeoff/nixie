import { screenMessage } from '@heynixie/screen-page';
import type { ScreenMessage } from '@heynixie/screen-page';
import type { ServedScreens } from '@heynixie/screens';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';

export interface ShownPlace {
  readonly sessionID: string;
  readonly screenID: string;
  readonly region: string;
}

// Follows a screen until its region shows a page, and gives the ID that the page shows under.
export async function readShownID(view: ServedScreens['view'], place: ShownPlace): Promise<string> {
  const received: ScreenMessage[] = [];

  const handlers = view.open(
    { screenID: place.screenID },
    {
      sessionID: place.sessionID,
      send: (data) => {
        const message: unknown = JSON.parse(String(data));

        received.push(screenMessage.parse(message));

        return true;
      },
      readWaitingBytes: () => 0,
      close: () => {},
    },
  );

  try {
    return await waitFor(() => {
      const scene = received.findLast((message) => message.kind === 'scene')?.scene;
      const page = scene?.layout?.regions.find((region) => region.region === place.region)?.page;

      invariant(page !== undefined && page !== null, 'the region shows no page yet');

      return page.shownID;
    });
  } finally {
    handlers.closed();
  }
}
