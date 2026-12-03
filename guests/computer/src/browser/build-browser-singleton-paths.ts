import { join } from 'node:path';

// The 3 links that Chromium keeps in its profile folder while it runs. A browser that ended without
// closing leaves them, and the next one reads the lock as another host's and never starts. The
// profile folder holds the user's browser data, so only these links are ever removed.
export function buildBrowserSingletonPaths(profile: string): string[] {
  return ['SingletonLock', 'SingletonSocket', 'SingletonCookie'].map((name) => join(profile, name));
}
