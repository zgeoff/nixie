import type { FramePage, LiveConnection } from '@heynixie/http-surface';
import type { Clock, WiredRead } from '@heynixie/kernel';
import type { ScreensParts, ScreensRead } from '../types.ts';
import type { Tickets } from './create-tickets.ts';

// What the web server's side of screens needs of the running host.
export interface ScreensHost {
  readonly read: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
  readonly clock: Clock;
}

export interface ServedScreens {
  readonly view: LiveConnection;
  readonly page: FramePage;
}

export type ReadScreens = <T>(work: (tx: ScreensRead) => Promise<T>) => Promise<T>;

export interface ServeParts {
  readonly screens: ScreensParts;
  readonly tickets: Tickets;
  readonly read: ReadScreens;
  readonly clock: Clock;
}

export type TicketTarget =
  | {
      readonly kind: 'page';
      readonly shownID: string;
      readonly instanceID: string;
      readonly widgetID: string;
      readonly revision: number;

      // The files of the revision that were forgotten. One more gives the page another address, so a
      // browser that holds the file loads the page again without it.
      readonly forgottenIDs: readonly string[];
    }
  | {
      readonly kind: 'picture';
      readonly shownID: string;
      readonly fileID: string;

      // the file that it was copied from
      readonly originalID: string;
      readonly isPhoto: boolean;
    };

// What one address below /rpc/pages/screens/ opens, and for whose browser.
export interface Ticket {
  readonly sessionID: string;
  readonly screenID: string;
  readonly target: TicketTarget;
}
