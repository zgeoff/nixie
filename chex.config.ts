import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { defineChex } from '@zgeoff/chex/config';
import { leakExceptions } from './apps/server/src/leak/leak-exceptions.ts';
import { collectCorePackageDirs } from './apps/server/src/test-utils/collect-core-package-dirs.ts';
import { readRepoPackages } from './apps/server/src/test-utils/read-repo-packages.ts';
import { toAdapterSystem } from './apps/server/src/test-utils/to-adapter-system.ts';
import { featureIDs } from './libs/contract/src/contract/feature-ids.ts';

const root = import.meta.dir;

const modules = await readRepoPackages(root, 'modules');
const adapters = await readdir(join(root, 'adapters'));

// `chex name-leaks` keeps the names of the features and of the outside services out of the code of
// the core modules and the contract. Each entry of the exceptions lists where the code holds such a
// name today.
export default defineChex({
  nameLeaks: {
    folders: collectCorePackageDirs(modules).map((directory) => `${directory}/src`),
    names: [...featureIDs, ...adapters.map((folder) => toAdapterSystem(folder))],
    skip: ['libs/contract/src/contract/feature-ids.ts'],

    // Names that are ordinary English words, or a term of nixie's glossary. An identifier that is
    // one of them alone, such as the `code` of an error or the `imp` of a sandbox, says nothing
    // about a feature, so only a longer identifier or a string counts.
    plainWords: [
      'code',
      'coding',
      'computer',
      'devices',
      'images',
      'imp',
      'listen',
      'mail',
      'search',
      'spend',
      'voice',
    ],

    // Identifiers that the platform defines, which say nothing about a feature
    ignoredIdentifiers: ['codePoint', 'codePointAt', 'fromCodePoint', 'searchParams'],
    exceptions: leakExceptions.names,
    owned: leakExceptions.owned,
  },
});
