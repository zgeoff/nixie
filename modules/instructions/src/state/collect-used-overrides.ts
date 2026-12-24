import { collectOverrideIssues } from '../prompt/collect-override-issues.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import type { PromptOverrides, PromptRegistry } from '../types.ts';

// Leaves out an override that a release no longer accepts, so the built-in prompt takes its place.
export function collectUsedOverrides(
  registry: PromptRegistry,
  bodies: readonly PromptBody[],
): PromptOverrides {
  return Object.fromEntries(
    bodies.flatMap((body) =>
      body.kind === 'override' && collectOverrideIssues(registry, body.prompt, body).length === 0
        ? [[body.prompt, { parts: body.parts, template: body.template }] as const]
        : [],
    ),
  );
}
