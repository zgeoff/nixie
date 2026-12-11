import type { AnswerFrame } from './types';

// A compaction's answer is a summary when it ends on its own with text and calls no tool.
export function pickSummaryText(frame: AnswerFrame): string | null {
  if (frame.stop !== 'end') {
    return null;
  }

  const content = frame.message.content;

  if (content.some((block) => block.type === 'call')) {
    return null;
  }

  const text = content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')
    .trim();

  return text === '' ? null : text;
}
