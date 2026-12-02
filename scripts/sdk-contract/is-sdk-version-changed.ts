const sdkPackage = '@anthropic-ai/claude-agent-sdk';

const versionFiles = new Set(['package.json', 'bun.lock']);

// The diff is the unified diff of the root package.json and bun.lock. A changed line that names
// the SDK package counts, whatever else it changes, because a needless run costs less than a
// missed one.
export function isSDKVersionChanged(diff: string): boolean {
  let file = '';

  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = line.slice('+++ b/'.length);
    } else if (line.startsWith('--- ')) {
      continue;
    } else if (
      (line.startsWith('+') || line.startsWith('-')) &&
      versionFiles.has(file) &&
      line.includes(sdkPackage)
    ) {
      return true;
    }
  }

  return false;
}
