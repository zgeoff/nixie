import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import type { PromptOverride, PromptRegistry } from '../types.ts';
import { collectAcceptedPaths } from './collect-accepted-paths.ts';
import { collectTemplatePaths } from './collect-template-paths.ts';
import { findPromptShape } from './find-prompt-shape.ts';
import { listPromptNames } from './list-prompt-names.ts';

// Everything that keeps an override out of use: a prompt that isn't here, each part the prompt lacks,
// and each value a part or the template names that it does not accept. It lists all of them, so
// fixing one never seems to bring another.
export function collectOverrideIssues(
  registry: PromptRegistry,
  prompt: string,
  override: PromptOverride,
): readonly InvalidInput[] {
  const shape = findPromptShape(registry, prompt);

  if (shape === null) {
    const names = listPromptNames(registry).join(', ');

    return [invalid(['prompt'], `there is no ${prompt} prompt here; the prompts are ${names}`)];
  }

  const partNames = Object.keys(shape.parts);

  const partIssues = Object.entries(override.parts).flatMap(([part, text]) => {
    const path = ['parts', part];

    if (!partNames.includes(part)) {
      return [
        invalid(
          path,
          `the ${prompt} prompt has no such part; its parts are ${partNames.join(', ')}`,
        ),
      ];
    }

    const accepted = collectAcceptedPaths(shape, part);

    return collectUnknownPaths(text, accepted).map((name) =>
      invalid(path, formatIssue(`the ${part} part of the ${prompt} prompt`, name, accepted)),
    );
  });

  const accepted = collectAcceptedPaths(shape, null);

  const templateIssues =
    override.template === null
      ? []
      : collectUnknownPaths(override.template, accepted).map((name) =>
          invalid(
            ['template'],
            formatIssue(`the template of the ${prompt} prompt`, name, accepted),
          ),
        );

  return [...partIssues, ...templateIssues];
}

function collectUnknownPaths(text: string, accepted: readonly string[]): readonly string[] {
  return [...new Set(collectTemplatePaths(text))].filter((path) => !accepted.includes(path));
}

function formatIssue(reader: string, path: string, accepted: readonly string[]): string {
  const fix = accepted.length === 0 ? 'no path' : accepted.join(', ');

  return `${reader} reads {{ ${path} }}, which it does not accept; it accepts ${fix}`;
}
