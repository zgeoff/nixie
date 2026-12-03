import { match } from 'ts-pattern';
import type { TurnOutcome, VoiceLines } from '../types';

export interface AnswerParts {
  // the text of each reply record that the turn wrote, in order
  readonly replies: readonly string[];
  readonly outcome: TurnOutcome;
  readonly lines: Pick<VoiceLines, 'couldntFinish' | 'needsApproval'>;
}

export interface AnswerText {
  readonly text: string;

  // true when the text is the fixed line in place of the turn's reply
  readonly isFixedLine: boolean;
}

// The whole text that the speech layer gets for a hand-off. A turn that failed, passed a limit or
// wrote no text gets the line that it couldn't finish, and a turn that ended on a proposal gets the
// line that it needs the user's approval. Neither claims an outcome, so the speech layer never invents one.
export function pickAnswerText(parts: AnswerParts): AnswerText {
  const text = parts.replies
    .map((reply) => reply.trim())
    .filter((reply) => reply !== '')
    .join('\n\n');

  return match(parts.outcome)
    .with('proposed', () => ({ text: parts.lines.needsApproval, isFixedLine: true }))
    .with('failed', () => ({ text: parts.lines.couldntFinish, isFixedLine: true }))
    .with('answered', () =>
      text === ''
        ? { text: parts.lines.couldntFinish, isFixedLine: true }
        : { text, isFixedLine: false },
    )
    .exhaustive();
}
