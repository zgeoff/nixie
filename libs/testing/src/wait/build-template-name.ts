// The name of a template that belongs to one checkout, for a build that bakes in absolute paths: the
// test bundle, the conversation guest, the web build and the previous-release builds. A build that
// embeds no path, such as the release bundle or the migrated data, keeps its plain name.
export function buildTemplateName(name: string, checkoutPath: string): string {
  const hash = new Bun.CryptoHasher('sha256').update(checkoutPath).digest('hex');

  return `${name}-${hash.slice(0, 8)}`;
}
