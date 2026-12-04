export interface SignUpFilledMessageFacts {
  readonly ownerName: string;
}

// What to tell the model when a sign-up's page stayed after the submit. The entry exists and holds
// the made password, because the site may have taken it even though the page did not move.
export function buildSignUpFilledMessage(facts: SignUpFilledMessageFacts): string {
  return [
    'The page stayed after the submit, so the site may not have made the account yet. The made ',
    'password is in the vault as a pending entry. Read the page: if the site asks for a code or ',
    'an email check, finish that step on the tab. Once the site accepts the account, sign in ',
    'with account.sign_in on its sign-in page, which makes the entry ready. If the site refused ',
    `the sign-up, tell ${facts.ownerName}, who can forget the pending entry on the vault screen.`,
  ].join('');
}
