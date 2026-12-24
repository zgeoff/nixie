import { SIGN_IN_RETURN_PATH } from './constants.ts';

// The address that you register with an outside service, on the one origin that browsers open nixie at.
export function buildSignInReturnURL(origin: string): string {
  return new URL(SIGN_IN_RETURN_PATH, origin).href;
}
