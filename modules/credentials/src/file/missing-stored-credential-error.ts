// A profile names a stored key that nobody has stored yet. The step fails and runs on no other
// credential, because a missing key never means that the sandbox host holds one.
export class MissingStoredCredentialError extends Error {
  constructor(name: string) {
    super(`the stored credential ${name} holds no key yet; add one on the admin page`);

    this.name = 'MissingStoredCredentialError';
  }
}
