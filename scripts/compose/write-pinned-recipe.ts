import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getStepEnv } from '../lib/get-step-env.ts';
import { pinRecipe } from './pin-recipe.ts';

// Copies the Compose recipe to the folder RECIPE_DIR, with the images that NIXIE and BACKUP name.
if (import.meta.main) {
  const folder = getStepEnv(process.env, 'RECIPE_DIR');
  const path = join(folder, 'compose.yaml');

  cpSync('deploy/compose', folder, { recursive: true });

  const pinned = pinRecipe(readFileSync(path, 'utf8'), {
    nixie: getStepEnv(process.env, 'NIXIE'),
    backup: getStepEnv(process.env, 'BACKUP'),
  });

  writeFileSync(path, pinned);
}
