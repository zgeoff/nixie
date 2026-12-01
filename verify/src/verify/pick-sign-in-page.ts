export type SignInPage = 'form' | 'signed-in';

// A browser with no session opens on the enrol form, and a signed-in one on the conversation. The
// page can still be loading, which shows neither.
export function pickSignInPage(snapshot: string): SignInPage | null {
  if (snapshot.includes('heading "Enrol this browser"')) {
    return 'form';
  }

  if (snapshot.includes('textbox "Message"')) {
    return 'signed-in';
  }

  return null;
}
