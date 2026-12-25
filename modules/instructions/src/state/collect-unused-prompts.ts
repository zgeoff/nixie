import { collectOverrideIssues } from '../prompt/collect-override-issues.ts';
import { listPromptNames } from '../prompt/list-prompt-names.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import type { PromptRegistry } from '../types.ts';

// The prompts here whose override names something that is gone, so the built-in one serves.
export function collectUnusedPrompts(
  registry: PromptRegistry,
  bodies: readonly PromptBody[],
): readonly string[] {
  return listPromptNames(registry).filter((prompt) =>
    bodies.some(
      (body) =>
        body.kind === 'override' &&
        body.prompt === prompt &&
        collectOverrideIssues(registry, prompt, body).length > 0,
    ),
  );
}
