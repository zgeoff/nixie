import type { RouteProfile } from '../types.ts';

export type RouteField = 'api' | 'baseURL' | 'credential';

export interface RouteFields {
  readonly api?: string | undefined;
  readonly baseURL?: string | undefined;
  readonly credential?: string | undefined;
}

// The first route field a profile names that differs from the binding's; a profile may repeat the
// binding's route but never change it, so it can't widen what the credential reaches.
export function pickRouteMismatch(input: RouteFields, route: RouteProfile): RouteField | null {
  if (input.api !== undefined && input.api !== route.api) {
    return 'api';
  }

  if (input.baseURL !== undefined && trimSlashes(input.baseURL) !== trimSlashes(route.baseURL)) {
    return 'baseURL';
  }

  if (input.credential !== undefined && input.credential !== route.credential.kind) {
    return 'credential';
  }

  return null;
}

// A trailing slash names the same endpoint, so v1's https://host/ matches a binding of https://host.
function trimSlashes(url: string): string {
  return url.replace(/\/+$/u, '');
}
