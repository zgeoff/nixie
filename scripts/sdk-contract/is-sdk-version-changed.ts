const sdkPackage = '@anthropic-ai/claude-agent-sdk';

const versionFiles = new Set(['package.json', 'bun.lock']);

// Any changed line that names the SDK counts, because a needless run costs less than a missed one.
// bun writes each lock entry on one line, and the formatter, which a required check runs, keeps
// each catalog version on the line of its name.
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
