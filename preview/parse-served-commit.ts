// The commit in git's HEAD file, or null when the preview wasn't built from a detached checkout.
export function parseServedCommit(head: string | null): string | null {
  return /^(?<commit>[0-9a-f]{40})\n?$/u.exec(head ?? '')?.groups?.['commit'] ?? null;
}
