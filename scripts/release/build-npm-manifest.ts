import { isRecord } from '@zgeoff/std';

interface NpmManifestInputs {
  // the package.json in the repository
  readonly source: unknown;

  // the catalog of the root package.json
  readonly catalog: Readonly<Record<string, string>>;

  // the packages that the user's own program brings too, each with the versions that work
  readonly peers: Readonly<Record<string, string>>;
  readonly folder: string;
  readonly version: string;
}

// The package.json of a published package. Every package is private in the repository and exports its
// source, and npm knows no catalog, so this writes the whole file.
export function buildNpmManifest(inputs: NpmManifestInputs): Readonly<Record<string, unknown>> {
  const source = isRecord(inputs.source) ? inputs.source : {};
  const declared = isRecord(source['dependencies']) ? Object.keys(source['dependencies']) : [];

  const dependencies = declared
    .filter((name) => !(name in inputs.peers))
    .map((name) => {
      const version = inputs.catalog[name];

      if (version === undefined) {
        throw new Error(`${inputs.folder} depends on ${name}, which npm can't install`);
      }

      return [name, version] as const;
    });

  return {
    name: source['name'],
    version: inputs.version,
    description: source['description'],
    license: 'MIT',
    repository: {
      type: 'git',
      url: 'git+https://github.com/zgeoff/nixie.git',
      directory: inputs.folder,
    },
    type: 'module',
    sideEffects: false,
    exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
    files: ['dist'],
    ...(dependencies.length === 0 ? {} : { dependencies: Object.fromEntries(dependencies) }),
    ...(Object.keys(inputs.peers).length === 0 ? {} : { peerDependencies: inputs.peers }),
  };
}
