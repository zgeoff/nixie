import type { LinkFetch } from '@heynixie/contract';

export async function readClientPage(
  url: string,
  response: Response,
  send: LinkFetch,
): Promise<string[]> {
  const html = await response.text();

  const scripts: string[] = [];
  const styles: string[] = [];
  let hasRoot = false;

  new HTMLRewriter()
    .on('div#root', {
      element() {
        hasRoot = true;
      },
    })
    .on('script[type="module"][src]', {
      element(tag) {
        scripts.push(tag.getAttribute('src') ?? '');
      },
    })
    .on('link[rel="stylesheet"][href]', {
      element(tag) {
        styles.push(tag.getAttribute('href') ?? '');
      },
    })
    .transform(html);

  if (!response.ok || !hasRoot || scripts.length === 0 || styles.length === 0) {
    return [`${url} did not serve the client root, module script and stylesheet`];
  }

  const failures: string[] = [];

  const assets = [
    ...scripts.map((path) => ({ path, expected: ['text/javascript', 'application/javascript'] })),
    ...styles.map((path) => ({ path, expected: ['text/css'] })),
  ];

  const origin = new URL(url).origin;

  for (const entry of assets) {
    const asset = URL.parse(entry.path, url);

    if (asset?.origin !== origin || !asset.pathname.startsWith('/assets/')) {
      failures.push('the client references an asset outside its assets folder');
      continue;
    }

    const reply = await send(asset.href, { redirect: 'manual' });

    const type = reply.headers.get('content-type')?.split(';')[0] ?? '';

    const content = await reply.text();

    if (!reply.ok || !entry.expected.includes(type) || !content.trim()) {
      failures.push(`missing or invalid client asset ${asset.pathname}`);
    }
  }

  return failures;
}
