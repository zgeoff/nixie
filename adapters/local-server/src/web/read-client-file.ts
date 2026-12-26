import { join } from 'node:path';

export type ClientFile =
  | { readonly kind: 'asset'; readonly file: Bun.BunFile; readonly cacheControl: string }
  | { readonly kind: 'page'; readonly file: Bun.BunFile }

  // The path is longer than the system lets a path be, so it names no file.
  | { readonly kind: 'too-long' }

  // The folder holds no page, so it is no build of the client.
  | { readonly kind: 'no-page' };

// The file of the web client's build at the path. Every path that names no file that the build serves
// is a page of the client, which its router draws.
export async function readClientFile(webDir: string, pathname: string): Promise<ClientFile> {
  const cacheControl = pickCacheControl(pathname);

  if (cacheControl !== null) {
    // The path of a parsed URL starts at the root and holds no climbing segment, so the file is
    // always inside the web folder. A decoded path could climb out of it.
    const asset = openFile(join(webDir, pathname));

    if (asset === null) {
      return { kind: 'too-long' };
    }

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
// others. A browser looks for a newer service worker on its own, and no cache may hide one.
function pickCacheControl(pathname: string): string | null {
  if (pathname.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }

  if (pathname === '/service-worker.js') {
    return 'no-cache';
  }

  return pathname.startsWith('/icons/') || pathname === '/manifest.webmanifest'
    ? 'public, max-age=3600'
    : null;
}

// The file at the path, or null for a path too long for the system, which Bun throws on at once.
function openFile(path: string): Bun.BunFile | null {
  try {
    return Bun.file(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENAMETOOLONG') {
      return null;
    }

    throw error;
  }
}
