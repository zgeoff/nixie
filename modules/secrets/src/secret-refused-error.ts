// A request the bound fetch refuses before it sends, or a reply it refuses to pass on. Its message
// never holds a secret value.
export class SecretRefusedError extends Error {
  constructor(reason: string) {
    super(reason);

    this.name = 'SecretRefusedError';
  }
}
