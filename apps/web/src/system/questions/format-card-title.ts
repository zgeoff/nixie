import type { WebModule } from '../modules/types.ts';
import type { Question } from './types.ts';

type Drawing = Extract<Question['description'], { kind: 'drawn' }>['value'];

// The headline of a question's card: what the module that owns the operation makes of it, or else
// nixie's own sentence. Without a drawing, the operation is all there is to show.
export function formatCardTitle(
  modules: readonly WebModule<string>[],
  operation: string,
  drawing: Drawing | null,
): string {
  const owner = modules.find((module) => module.approval?.operation === operation);
  const preview = drawing === null ? null : owner?.approval?.preview(drawing.fields);

  return preview ?? drawing?.sentence ?? operation;
}
