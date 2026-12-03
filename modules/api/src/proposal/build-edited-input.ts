import type { InputEdit, InputEditRequest } from '@heynixie/policy/action';
import { inputEditors } from '../utils/input-editors';

// The edited input of an approved call: the feature that owns the tool answers, and a tool with no
// editor answers none.
export function buildEditedInput(request: InputEditRequest): InputEdit {
  for (const edit of inputEditors.list()) {
    const result = edit(request);

    if (result.status !== 'none') {
      return result;
    }
  }

  return { status: 'none' };
}
