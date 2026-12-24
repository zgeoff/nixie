import type { TestPage } from './start-test-site.ts';

// A page that embeds a frame of another site, at the address that the site's port gives.
export function buildFramePage(toAddress: (port: string) => string): TestPage {
  return (_, port) =>
    new Response(`<title>Gate</title>Gate<iframe src="${toAddress(String(port))}"></iframe>`, {
      headers: { 'Content-Type': 'text/html' },
    });
}
