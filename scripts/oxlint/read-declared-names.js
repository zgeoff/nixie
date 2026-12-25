import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

// Who owns each name, read from the packages under modules/, and which owners a file may name.
export function readDeclaredNames(root = repoRoot) {
  const owners = new Map();

  for (const folder of listFolders(join(root, 'modules'))) {
    const source = readSource(join(root, 'modules', folder, 'src'));

    for (const name of collectOwnNames(folder, source)) {
      owners.set(name, folder);
    }
  }

  const routeOwners = readRouteOwners(root);

  return {
    findOwner: (text) => findOwner(owners, text),
    findRouteOwner: (text) => routeOwners.get(/^\/[a-z-]+/u.exec(text)?.[0]) ?? null,
    readNamer: (file) => readNamer(root, file),
  };
}

function listFolders(folder) {
  return existsSync(folder)
    ? readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    : [];
}

const testFile = /\.test\.tsx?$/u;

function readSource(folder) {
  if (!existsSync(folder)) {
    return '';
  }

  return readdirSync(folder, { recursive: true })
    .map(String)
    .filter(
      (file) =>
        /\.tsx?$/u.test(file) &&
        !testFile.test(file) &&
        !file.split(/[\\/]/u).includes('test-utils'),
    )
    .map((file) => readFileSync(join(folder, file), 'utf8'))
    .join('\n');
}

// The names in a package's own code that start with its feature's name, such as tasks.create. A name
// of another package that the code uses starts with that package's.
function collectOwnNames(folder, source) {
  const features = new Set([folder, ...collectFeatureNames(source)]);

  return new Set(
    [...source.matchAll(/'(?<feature>[a-z][a-z-]*)\.[a-z][a-z-]*'/gu)]
      .filter((found) => features.has(found.groups.feature))
      .map((found) => found[0].slice(1, -1)),
  );
}

// The name that defineFeature gets, written there or in a constant. It can differ from the folder's.
function collectFeatureNames(source) {
  return [
    ...source.matchAll(
      /defineFeature\b[^;]*?\(\{\s*name: (?:'(?<text>[a-z-]+)'|(?<constant>\w+))/gu,
    ),
  ].flatMap((found) => {
    const constant = found.groups.constant;

    const text =
      constant === undefined
        ? found.groups.text
        : new RegExp(`const ${constant} = '([a-z-]+)'`, 'u').exec(source)?.[1];

    return text === undefined ? [] : [text];
  });
}

// The folder of pages that owns each path, by the path's first part. The home page is no feature's,
// because the shell links to it too.
function readRouteOwners(root) {
  const features = join(root, 'apps/web/src/features');

  return new Map(
    listFolders(features).flatMap((folder) =>
      [...readSource(join(features, folder)).matchAll(/\bpath: '(?<path>\/[a-z-]+)/gu)].map(
        (found) => [found.groups.path, folder],
      ),
    ),
  );
}

// The folder of the package that owns a name, or null for text that is no name. The start of a name,
// such as tasks. or kernel.question-, names each event kind that it starts, and tasks.* each
// operation.
function findOwner(owners, written) {
  const text = written.replace(/\.\*$/u, '.');

  if (!/^[a-z][a-z-]*\.[a-z-]*$/u.test(text)) {
    return null;
  }

  const exact = owners.get(text);

  if (exact !== undefined || !/[.-]$/u.test(text)) {
    return exact ?? null;
  }

  return [...owners].find(([name]) => name.startsWith(text))?.[1] ?? null;
}

// The package that a file answers for, with the folders under modules/ whose names it may use, or null
// for a file of no package.
function readNamer(root, file) {
  const [group, folder, , area, feature] = file.split('/');

  if (group === 'apps' && folder === 'web') {
    const core = readCore(root);

    // a folder of pages stands for the package of the same name, and the rest of the client for core
    if (area !== 'features' || feature === undefined) {
      return { name: 'the web client outside its features', mayName: core, pages: null };
    }

    const namer = readPackageNamer(
      root,
      `modules/${feature}`,
      `apps/web/src/features/${feature}, as modules/${feature},`,
    );

    return { ...namer, mayName: new Set([...namer.mayName, ...core]), pages: feature };
  }

  return folder === undefined
    ? null
    : readPackageNamer(root, `${group}/${folder}`, `${group}/${folder}`);
}

// Read as text, because lint loads this file in a runtime that may not run TypeScript.
function readCore(root) {
  const kinds = readFileSync(join(root, 'scripts/boundaries/reserved-kinds.ts'), 'utf8');

  return new Set(
    [...kinds.matchAll(/'modules\/(?<folder>[\w-]+)': 'core'/gu)].map(
      (found) => found.groups.folder,
    ),
  );
}

function readPackageNamer(root, path, shown) {
  const manifest = join(root, path, 'package.json');

  const dependencies = existsSync(manifest)
    ? Object.keys(JSON.parse(readFileSync(manifest, 'utf8')).dependencies ?? {})
    : [];

  return {
    name: shown,
    mayName: new Set([
      path.split('/')[1],
      ...dependencies
        .filter((name) => name.startsWith('@heynixie/'))
        .map((name) => name.slice('@heynixie/'.length)),
    ]),
  };
}
