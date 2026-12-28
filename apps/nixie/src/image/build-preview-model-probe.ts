import { runPreviewModelCheck } from './run-preview-model-check.ts';

export function buildPreviewModelProbe(): string {
  return `try {
    await (${runPreviewModelCheck.toString()})(process.env, fetch);
  } catch {
    process.exitCode = 1;
  }`;
}
