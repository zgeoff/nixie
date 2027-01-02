import type { SignInPage } from './types.ts';

// Each pattern matches an element line of the accessibility snapshot, never the same words inside
// another element's text.
const enrolHeadingPattern = /^\s*- heading "Enrol this browser"(?: \[[^\]]*\])*:?$/mu;
const messageBoxPattern = /^\s*- textbox "Message"(?: \[[^\]]*\])*(?::.*)?$/mu;

// The composer's button: of a thread, or of the page that starts one, which opens with no threads.
const sendButtonPattern = /^\s*- button "(?:Send|Start thread)"(?: \[[^\]]*\])*:?$/mu;

export function pickSignInPage(snapshot: string): SignInPage | null {
  if (enrolHeadingPattern.test(snapshot)) {
    return 'form';
  }

  if (messageBoxPattern.test(snapshot) && sendButtonPattern.test(snapshot)) {
    return 'signed-in';
  }

  return null;
}
