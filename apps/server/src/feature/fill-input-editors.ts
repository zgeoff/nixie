import type { InputEditor } from '@heynixie/api';
import { inputEditors } from '@heynixie/api';
import { buildEditedMailInput } from '@heynixie/google';

interface InputEditorsConfig {
  readonly google?: unknown;
}

// Fills the list of editors that apply an approval's edit with the editors of the features that are
// on. It runs before any part starts.
export function fillInputEditors(config: InputEditorsConfig): void {
  const editors: readonly InputEditor[] = config.google === undefined ? [] : [buildEditedMailInput];

  inputEditors.set(editors);
}
