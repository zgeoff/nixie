import { PERSONA_NAME } from '../constants.ts';
import { collectAcceptedPaths } from '../prompt/collect-accepted-paths.ts';
import { collectOverrideIssues } from '../prompt/collect-override-issues.ts';
import { findPromptShape } from '../prompt/find-prompt-shape.ts';
import { pickPromptSafety } from '../prompt/pick-prompt-safety.ts';
import type { ReadOutput } from '../schema/constants.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import type { PromptRegistry } from '../types.ts';
import { toOutputIssue } from './to-output-issue.ts';

export interface ReadPrompt {
  readonly prompt: string;
  readonly version: number | null;

  // null for the built-in words
  readonly body: PromptBody | null;
}

// Every text of the prompt, yours beside the built-in one, in the prompt's order, with what you wrote
// for a part that is gone at the end.
export function buildReadOutput(registry: PromptRegistry, read: ReadPrompt): ReadOutput {
  const prompt = read.prompt;
  const version = read.version;
  const body = read.body;

  if (prompt === PERSONA_NAME) {
    return { prompt: PERSONA_NAME, version, text: body?.kind === 'persona' ? body.text : '' };
  }

  const shape = findPromptShape(registry, prompt);
  const override = body?.kind === 'override' ? body : { parts: {}, template: null };

  const yours = new Map(Object.entries(override.parts));

  const issues = collectOverrideIssues(registry, prompt, override);
  const builtIn = Object.entries(shape?.parts ?? {});
  const gone = [...yours].filter(([name]) => !builtIn.some(([own]) => own === name));
  const isUsed = issues.length === 0;
  const inForce = isUsed ? override : null;

  return {
    prompt,
    version,
    isUsed,
    issues: issues.map((issue) => toOutputIssue(issue)),
    safety: shape === null ? null : pickPromptSafety(shape, inForce),
    parts: [
      ...builtIn.map(([name, part]) => ({
        name,
        builtIn: part.text,
        yours: yours.get(name) ?? null,
        values: shape === null ? [] : collectAcceptedPaths(shape, name),
      })),
      ...gone.map(([name, text]) => ({ name, builtIn: null, yours: text, values: [] })),
    ],
    template: {
      builtIn: shape?.template ?? null,
      yours: override.template,
      values: shape === null ? [] : collectAcceptedPaths(shape, null),
    },
  };
}
