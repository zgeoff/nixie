import { defineChex } from '@zgeoff/chex/config';
import { pickNameLeaks } from './scripts/boundaries/pick-name-leaks.ts';
import { readWorkspacePackages } from './scripts/boundaries/read-workspace-packages.ts';

// `chex name-leaks` keeps each feature's name out of the code of the core packages.
const packages = await readWorkspacePackages(import.meta.dir);

export default defineChex({
  nameLeaks: pickNameLeaks(packages),
});
