import type { Permission } from '../types.ts';

export interface StandInRequest {
  readonly method: string;

  // The real address with no query, such as https://gmail.googleapis.com/gmail/v1/users/me/labels.
  readonly address: string;
  readonly query: URLSearchParams;
  readonly headers: Headers;
  readonly body: string;

  // The address of the account whose token the request carried, or null for none that counts.
  readonly account: string | null;
}

export interface StandInAnswer {
  // What the account needs for it.
  readonly permission: Permission;
  readonly answer: () => Response | Promise<Response>;
}

// One of Google's APIs in the stand-in, which gives null for a request of another one.
export type StandInAPI = (request: StandInRequest) => StandInAnswer | null;
