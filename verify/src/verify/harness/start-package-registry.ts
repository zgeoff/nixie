export interface PackageRegistry {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

const NAME = 'tide-ink';
const KEPT_VERSION = '1.0.0';
const HUGE_VERSION = '2.0.0';

// more than nixie takes
const HUGE_BYTES = 64 * 1024 * 1024;

// Its one function writes a text in blue, so a picture shows whether the page could use it.
const FILES = {
  'package/package.json': JSON.stringify({
    name: NAME,
    version: KEPT_VERSION,
    main: 'dist/tide-ink.js',
  }),
  'package/dist/tide-ink.js': `globalThis.tideInk = (element, text) => {
  element.textContent = text;
  element.style.color = 'rgb(0, 80, 200)';
};
`,
};

// A stand-in for the npm registry, with one invented package. Its second version is too big for nixie,
// so it has no tarball, and nothing else is there.
export async function startPackageRegistry(): Promise<PackageRegistry> {
  const tarball = await new Bun.Archive(FILES, { compress: 'gzip' }).bytes();

  const sizes = Object.values(FILES).map((text) => Buffer.byteLength(text));
  const integrity = `sha512-${new Bun.CryptoHasher('sha512').update(tarball).digest('base64')}`;

  const buildDocument = (version: string, unpackedSize: number) => ({
    name: NAME,
    version,
    _npmUser: { name: 'harbour-office' },
    dist: { integrity, unpackedSize },
  });

  const kept = buildDocument(
    KEPT_VERSION,
    sizes.reduce((sum, size) => sum + size, 0),
  );

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      [`/${NAME}/${KEPT_VERSION}`]: () => Response.json(kept),
      [`/${NAME}/${HUGE_VERSION}`]: () => Response.json(buildDocument(HUGE_VERSION, HUGE_BYTES)),
      [`/${NAME}/-/${NAME}-${KEPT_VERSION}.tgz`]: () => new Response(tarball),
    },

    // Any other package ends here and never at the real registry.
    fetch: () => new Response(null, { status: 404 }),
  });

  return { url: server.url.href, stop: () => server.stop(true) };
}
