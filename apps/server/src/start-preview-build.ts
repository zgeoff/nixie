import { $ } from 'bun';
import type { PreviewBuildRun } from './release/read-device-preview-build';

// Runs the web app's preview build in a Bun process of its own, and resolves when it exits.
export async function startPreviewBuild(run: PreviewBuildRun): Promise<void> {
  await $`bun ${run.script} ${run.folder}`.cwd(run.directory).quiet();
}
