import type { Revision } from './types.ts';

// SHA-256 over the name and every statement, so renaming, editing, adding or removing a statement
// in a released revision changes the checksum.
export function buildRevisionChecksum(revision: Revision): string {
  const content = JSON.stringify({ name: revision.name, statements: revision.statements });

  return new Bun.CryptoHasher('sha256').update(content).digest('hex');
}
