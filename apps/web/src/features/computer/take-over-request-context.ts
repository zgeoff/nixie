import { createContext } from 'react';

// The one take-over that the banner's button asks of the Computer page, which takes over as soon as the
// desktop shows. It lives in the page's memory, so a link or a refresh only watches.
export interface TakeOverRequest {
  readonly reason: string | null;
  readonly isAsked: boolean;
  readonly isChecking: boolean;
  readonly isCurrent: () => boolean;
  readonly ask: () => void;
  readonly clear: () => void;
}

export const TakeOverRequestContext = createContext<TakeOverRequest>({
  reason: null,
  isAsked: false,
  isChecking: false,
  isCurrent: () => false,
  ask: () => {},
  clear: () => {},
});
