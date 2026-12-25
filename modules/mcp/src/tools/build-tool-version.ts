import type { JsonValue } from '@heynixie/kernel';
import type { ConnectedServer, OfferedTool, ToolVersion } from '../types.ts';
import { buildCanonicalJSON } from './build-canonical-json.ts';

// Changes with anything that the user's yes to a call was about. Which server it is and where come
// first, and then all that the server and the user's correction say of the tool.
export function buildToolVersion(
  server: Pick<ConnectedServer, 'id' | 'address'>,
  tool: OfferedTool,
): ToolVersion {
  return `${toDigest([server.id, { ...server.address }])}-${toDigest({ ...tool })}`;
}

function toDigest(value: JsonValue): string {
  return new Bun.CryptoHasher('sha256').update(buildCanonicalJSON(value)).digest('hex');
}
