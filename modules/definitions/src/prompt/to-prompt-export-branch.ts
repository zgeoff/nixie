import type { PromptTarget } from '@heynixie/prompts';

export function toPromptExportBranch(promptID: PromptTarget): string {
  return `nixie/prompt/${promptID}`;
}
