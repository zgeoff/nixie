import type { ModelEvent, ModelRequest, ProviderProfile } from '../types.ts';

// What the host sends the model guest. request numbers each request on one channel.
export type HostFrame =
  | {
      readonly type: 'request';
      readonly request: number;
      readonly profile: ProviderProfile;
      readonly body: ModelRequest;
    }
  | { readonly type: 'abort'; readonly request: number };

// What the guest sends back: each event of a request, ending with its answer or failure.
export type GuestFrame = ModelEvent & { readonly request: number };
