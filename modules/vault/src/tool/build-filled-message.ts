export interface FilledMessageFacts {
  readonly isAssistantOwned: boolean;
  readonly isMailOn: boolean;
  readonly ownerName: string;
}

// What to tell the model when the page stayed after the submit: the site did not take the password.
// Its own account has a way back in through its own mailbox, and any other account is the owner's.
export function buildFilledMessage(facts: FilledMessageFacts): string {
  if (facts.isAssistantOwned && facts.isMailOn) {
    return [
      'The page stayed after the submit, so the site did not take the password. This is your own ',
      'account, so reset the password: set a wake rule with mail.wake_set for the mail of the ',
      'site, ask the site for the reset, read the mail with mail.read when the wake arrives, open ',
      'its link, then call account.rotate on the reset page.',
    ].join('');
  }

  return [
    'The page stayed after the submit, so the site did not take the password. Ask ',
    `${facts.ownerName} to fix the password in the vault, and do not guess another one.`,
  ].join('');
}
