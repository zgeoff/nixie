import { isRecord } from '@zgeoff/std';

// The commit that a release shipped, from the text of its release.json. It throws on a file that
// names another release, or no full commit ID.
export function parseShippedCommit(text: string, tag: string): string {
  const parsed: unknown = JSON.parse(text);
  const release = isRecord(parsed) ? parsed : {};
  const commit = release['commit'];

  if (release['tag'] !== tag) {
    throw new Error(`release.json of ${tag} names the release ${String(release['tag'])}`);
  }

  if (typeof commit !== 'string' || !/^[0-9a-f]{40}$/u.test(commit)) {
    throw new Error(`release.json of ${tag} names no full commit ID`);
  }

  return commit;
}
