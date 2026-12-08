// Loads the library at the pinned version, or at the version before it when `LIB` is `old`, so one
// guest and one host program can write a store under one version and open it under the next.
const old = './node_modules/pi-durable-old';
const oldScope = `${old}/node_modules/@earendil-works`;

export interface Library {
  readonly durable: typeof import('@earendil-works/pi-durable');
  readonly sqlite: typeof import('@earendil-works/pi-durable/storage/sqlite');
  readonly models: typeof import('@earendil-works/pi-ai/models');
  readonly anthropic: typeof import('@earendil-works/pi-ai/providers/anthropic');
  readonly schema: typeof import('@earendil-works/pi-schema');
  readonly context: typeof import('@earendil-works/chord/context');
  readonly version: string;
}

export async function loadLibrary(): Promise<Library> {
  if (process.env['LIB'] === 'old') {
    const manifest: { version: string } = await Bun.file(new URL(`${old}/package.json`, import.meta.url)).json();

    return {
      durable: await import(`${old}/dist/index.js`),
      sqlite: await import(`${old}/dist/storage/sqlite/index.js`),
      models: await import(`${oldScope}/pi-ai/dist/models.js`),
      anthropic: await import(`${oldScope}/pi-ai/dist/providers/anthropic.js`),
      schema: await import(`${oldScope}/pi-schema/dist/index.js`),
      context: await import(`${oldScope}/chord/dist/context/index.js`),
      version: manifest.version,
    };
  }

  return {
    durable: await import('@earendil-works/pi-durable'),
    sqlite: await import('@earendil-works/pi-durable/storage/sqlite'),
    models: await import('@earendil-works/pi-ai/models'),
    anthropic: await import('@earendil-works/pi-ai/providers/anthropic'),
    schema: await import('@earendil-works/pi-schema'),
    context: await import('@earendil-works/chord/context'),
    version: '1.8.0',
  };
}
