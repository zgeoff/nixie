import type { ToolVersion } from '@heynixie/actions';

// Whether a tool has another pin than the one a decision covered. A rule or a declaration that
// changed since is decided again under the rules now, so only the tool's own pin moves a call. A
// decision on a tool with no pin never moves.
export function isCallVersionMoved(loaded: ToolVersion, current: ToolVersion): boolean {
  return loaded.pinHash !== undefined && loaded.pinHash !== current.pinHash;
}
