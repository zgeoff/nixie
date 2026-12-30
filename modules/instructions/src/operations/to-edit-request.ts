import { normalizeInstructions } from '../definitions/normalize-instructions.ts';
import type { PromptChange, PromptEditRequest } from '../edit/types.ts';
import type { EditInput } from '../schema/constants.ts';

export interface PromptEditDraft extends PromptEditRequest {
  readonly agentID: string | null;
  readonly version: number | null;
  readonly reason: string | null;
}

// The edit in the one form that nixie checks, shows on the card and stores.
export function toEditRequest(input: EditInput): PromptEditDraft {
  const reason = normalizeInstructions(input.reason ?? '').trim();

  return {
    prompt: input.prompt,
    part: input.part ?? null,
    agentID: input.agentID ?? null,
    version: input.version,
    reason: reason === '' ? null : reason,
    change: input.reset === true ? 'reset' : toTextEdit(input),
  };
}

function toTextEdit(input: EditInput): Exclude<PromptChange, 'reset'> {
  return {
    ...(input.body === undefined ? {} : { body: normalizeInstructions(input.body) }),
    ...(input.append === undefined ? {} : { append: normalizeInstructions(input.append) }),
    ...(input.changes === undefined
      ? {}
      : {
          changes: input.changes.map((change) => ({
            ...change,
            find: normalizeInstructions(change.find),
            replace: normalizeInstructions(change.replace),
          })),
        }),
  };
}
