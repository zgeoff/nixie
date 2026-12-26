// Nothing answered at the sandbox host, such as while it restarts. A host that answered and refused
// is never this.
export class HostSilentError extends Error {
  override readonly name = 'HostSilentError';
}
