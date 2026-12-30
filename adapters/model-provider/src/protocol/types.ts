import type { ModelRequest, ProviderProfile } from '../types.ts';

// What the host sends the model guest: one request, then at most an abort of it. The guest sends back
// the events of the answer, one to a frame.
export type HostFrame =
  | {
      readonly type: 'request';
      readonly profile: ProviderProfile;
      readonly body: ModelRequest;
    }
  | { readonly type: 'abort' };
