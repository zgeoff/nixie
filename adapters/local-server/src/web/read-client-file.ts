import { join } from 'node:path';

export type ClientFile =
  | { readonly kind: 'asset'; readonly file: Bun.BunFile; readonly cacheControl: string }
  | { readonly kind: 'page'; readonly file: Bun.BunFile }

  // The folder holds no page, so it is no build of the client.
  | { readonly kind: 'no-page' };

// The file of the web client's build at the path. Every path that names no file that the build serves
// is a page of the client, which its router draws.
export async function readClientFile(webDir: string, pathname: string): Promise<ClientFile> {
  const cacheControl = pickCacheControl(pathname);

  if (cacheControl !== null) {
    // The path of a parsed URL starts at the root and holds no climbing segment, so the file is
    // always inside the web folder. A decoded path could climb out of it.
    const asset = Bun.file(join(webDir, pathname));

    const exists = await asset.exists();

    if (exists) {
      return { kind: 'asset', file: asset, cacheControl };
    }
  }

  const page = Bun.file(join(webDir, 'index.html'));

  const isBuilt = await page.exists();

  return isBuilt ? { kind: 'page', file: page } : { kind: 'no-page' };
}

// The build puts a hash of the content in the name of each file in assets, and a fixed name on the
// others.
function pickCacheControl(pathname: string): string | null {
  if (pathname.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }

  return pathname.startsWith('/icons/') || pathname === '/manifest.webmanifest'
    ? 'public, max-age=3600'
    : null;
}
