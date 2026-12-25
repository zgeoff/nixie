import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getStepEnv } from '../lib/get-step-env.ts';
import { pinRecipe } from './pin-recipe.ts';
import type { RecipeImages } from './pin-recipe.ts';

// Copies the Compose recipe of the repository to the folder, with these images in place of the
// placeholders.
export function writePinnedRecipe(folder: string, images: RecipeImages): void {
  const path = join(folder, 'compose.yaml');

  cpSync('deploy/compose', folder, { recursive: true });
  writeFileSync(path, pinRecipe(readFileSync(path, 'utf8'), images));
}

if (import.meta.main) {
  writePinnedRecipe(getStepEnv(process.env, 'RECIPE_DIR'), {
    nixie: getStepEnv(process.env, 'NIXIE'),
    backup: getStepEnv(process.env, 'BACKUP'),
  });
}
