// Where the relay's connections land on this host.
export interface RelayTarget {
  readonly host: string;
  readonly port: number;
}

// The frames between the relay in a Docker test sandbox and the host, one connection per id. They
// stand in for impd's reverse forward, which carries each guest connection to the host.
export type RelayFrame =
  | { readonly type: 'ready' }
  | { readonly type: 'open'; readonly id: number }
  | { readonly type: 'data'; readonly id: number; readonly data: string }
  | { readonly type: 'end'; readonly id: number }
  | { readonly type: 'close'; readonly id: number };

export type HostFrame = Exclude<RelayFrame, { type: 'ready' } | { type: 'open' }>;
