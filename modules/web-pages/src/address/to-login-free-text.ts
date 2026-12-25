// A URL drops the spaces and the control characters before its scheme.
const LOGIN = /^(?<start>\W*(?:https?:[/\\]*|[a-z][\w+.-]*:\/\/))[^/\\?#]*@/iu;

// An address as it was written, without the user name and the password that it may hold, so nixie can
// show and keep it.
export function toLoginFreeText(text: string): string {
  // A URL drops each line break and tab, so a login with one inside is still a login.
  const written = text.replaceAll(/[\t\n\r]/gu, '');
  const free = written.replace(LOGIN, '$<start>');

  return free === written ? text : free;
}
