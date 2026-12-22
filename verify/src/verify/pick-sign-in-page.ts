import type { SignInPage } from './types.ts';

// Each pattern matches an element line of the accessibility snapshot, never the same words inside
// another element's text.
const enrolHeadingPattern = /^\s*- heading "Enrol this browser"(?: \[[^\]]*\])*:?$/mu;
const messageBoxPattern = /^\s*- textbox "Message"(?: \[[^\]]*\])*(?::.*)?$/mu;
const sendButtonPattern = /^\s*- button "Send"(?: \[[^\]]*\])*:?$/mu;

export function pickSignInPage(snapshot: string): SignInPage | null {
  if (enrolHeadingPattern.test(snapshot)) {
    return 'form';
  }

  if (messageBoxPattern.test(snapshot) && sendButtonPattern.test(snapshot)) {
    return 'signed-in';
  }

  return null;
}
