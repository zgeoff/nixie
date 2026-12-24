import type { ConnectedServer, ListedTool } from '../types.ts';
import { buildCanonicalJSON } from './build-canonical-json.ts';

// Changes with anything that the user's yes to a call was about: which server, where it is, and all
// that it says of the tool.
export function buildToolVersion(
  server: Pick<ConnectedServer, 'id' | 'address'>,
  tool: ListedTool,
): string {
  const facts = buildCanonicalJSON([server.id, { ...server.address }, { ...tool }]);

  return new Bun.CryptoHasher('sha256').update(facts).digest('hex');
}
