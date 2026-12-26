// Apart from the other tags, because the removal of old snapshots names the newest by it.
export function formatPublishTag(publish: number): string {
  return `publish-${String(publish)}`;
}
