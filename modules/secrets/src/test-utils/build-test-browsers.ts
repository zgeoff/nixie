import type { SignInBrowsers } from '../sign-in/types.ts';

// Browsers for a test that finishes no sign-in: no session of theirs is open.
export function buildTestBrowsers(overrides: Partial<SignInBrowsers> = {}): SignInBrowsers {
  return {
    isSessionOpen: () => Promise.resolve(false),
    sessionType: 'shed.session',
    returnURL: null,
    ...overrides,
  };
}
