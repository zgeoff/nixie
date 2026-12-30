// Thrown inside an approval's commit to roll it back while nixie can't resolve who asked.
export class UnresolvedCommitError extends Error {
  constructor() {
    super('nixie cannot resolve who asked for the approved action');

    this.name = 'UnresolvedCommitError';
  }
}
