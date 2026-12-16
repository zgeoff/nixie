// What the guest sends in place of the credential. The host's broker swaps it for the real one on
// the way out, so the code that parses the provider's answers never holds a secret.
export const CREDENTIAL_STAND_IN = 'nixie-credential-stand-in';
