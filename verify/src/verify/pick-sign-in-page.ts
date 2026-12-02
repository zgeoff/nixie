import type { SignInPage } from './types';

// Each pattern matches an element line of the accessibility snapshot, never the same words inside
// another element's text.
const enrolHeadingPattern = /^\s*- heading "Enrol this browser"(?: \[[^\]]*\])*:?$/mu;
const messageBoxPattern = /^\s*- textbox "Message"(?: \[[^\]]*\])*(?::.*)?$/mu;
const sendButtonPattern = /^\s*- button "Send"(?: \[[^\]]*\])*:?$/mu;

// A browser with no session opens on the enrol form, and a signed-in one on the conversation's
// composer. A page that is still loading shows neither.
export function pickSignInPage(snapshot: string): SignInPage | null {
  if (enrolHeadingPattern.test(snapshot)) {
    return 'form';
  }

  if (messageBoxPattern.test(snapshot) && sendButtonPattern.test(snapshot)) {
    return 'signed-in';
  }

  return null;
}
