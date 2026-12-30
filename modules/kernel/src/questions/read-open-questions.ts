import type { KernelParts, KernelReadTx } from '../kernel-parts.ts';
import type { Question } from '../types.ts';
import type { QuestionsAbout } from './types.ts';

// The open questions whose held action names the subject in its cause, or uses it, oldest first.
export function readOpenQuestions(
  ktx: KernelReadTx,
  parts: KernelParts,
  about: QuestionsAbout,
): Promise<readonly Question[]> {
  return parts().questions.read(ktx, {
    state: 'open',
    ...('uses' in about ? { uses: about.uses } : { cause: about }),
  });
}
