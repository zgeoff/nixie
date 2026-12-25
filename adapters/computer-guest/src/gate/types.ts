import type { CheckedRequest } from '../daemon/types.ts';

// A request as the site will get it.
export interface LeavingRequest {
  readonly url: string;
  readonly headers: string;
  readonly body: string;
}

// Why the scan keeps a request in, or null when it may go. A scan that fails keeps it in too.
export type ScanLeaving = (request: LeavingRequest) => Promise<string | null>;

// scan: nixie keeps the request in. posts-elsewhere: a form that posts to another origin.
export type GateRefusal = 'scan' | 'posts-elsewhere';

export interface GateOptions {
  readonly scan: ScanLeaving;

  // whether a tab holds a value that nixie typed
  readonly hasTypedValue: () => boolean;

  // asked before each request while one does
  readonly checkRequest: (request: CheckedRequest) => Promise<string | null>;
  readonly log: (line: string) => void;
}

export interface FormHold {
  // whether it kept one in
  readonly hasKept: () => boolean;
  readonly release: () => void;
}

export interface RequestGate {
  // The refusal of the last page load of a frame, given once, or null when it was let go. The ID is
  // Chromium's own.
  readonly takeRefusal: (frameID: string) => GateRefusal | null;

  // Keeps in each page load of a frame that sends a form, until the hold is released.
  readonly holdForms: (frameID: string) => FormHold;
}
