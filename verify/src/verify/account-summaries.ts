// What the registry says of the actions that sign in, sign up and pay in the assistant's browser
export const accountSummaries = {
  signIn:
    "Add the vault entry `library card` for the harness page, which the vault page adds only after a passkey tap, send the owner message that asks the assistant to sign in to it, and queue the scripted model turn: open the harness's /login page, call account.sign_in on the entry, then the closing reply --text. Returns the entry's short ID. Needs a start with NIXIE_VERIFY_VAULT=1",
  signUp:
    "Send the owner message that asks the assistant to sign up for the garden forum, and queue the scripted model turn: open the harness's /join page, call account.sign_up with the label `garden forum`, then the closing reply --text. Needs a start with NIXIE_VERIFY_VAULT=1",
  payWithCard:
    "Add the vault card `club card` for the harness checkout, which the vault page adds only after a passkey tap, send the owner message that asks the assistant to buy the font licence with it, and queue the scripted model turn: open the harness's /checkout page, call wallet.pay for 8.00 USD on the card, then the closing reply --text. Returns the card's short ID. Needs a start with NIXIE_VERIFY_WALLET=1",
} as const;
