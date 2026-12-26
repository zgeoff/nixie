import type { Question } from './types.ts';

type Drawn = Extract<Question['description'], { kind: 'drawn' }>['value'];

// What a card says once its words are erased. The label of its button can quote the words of the action
// itself, so it stays only while that action does.
export function buildErasedDescription(
  drawn: Drawn,
  operation: string,
  isActionForgotten: boolean,
): Drawn {
  const label = isActionForgotten ? undefined : drawn.approveLabel;

  return { ...drawn, sentence: label ?? operation, fields: [] };
}
