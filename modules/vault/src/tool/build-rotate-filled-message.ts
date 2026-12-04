// What to tell the model when a rotate's page stayed after the submit: the site did not change the
// password, and the entry keeps the old one.
export function buildRotateFilledMessage(): string {
  return [
    'The page stayed after the submit, so the site did not change the password, and the entry ',
    'keeps the one it has. Read the page for the site’s reason, then call account.rotate again ',
    'on the right page.',
  ].join('');
}
