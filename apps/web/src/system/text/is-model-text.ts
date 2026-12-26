export interface SaidText {
  readonly text: string;

  // Whether a conversation or a task said it, and not a person or a feature such as mail.
  readonly isFromThread: boolean;
}

// The opening mark alone, because a long text can be cut before the closing one.
const OUTSIDE_MARK = '<tool-result source="untrusted"';

// Whether the model wrote all of a text, so a page may format it. nixie marks what came from outside
// in a text, such as a provider's error, so a text that holds a mark isn't the model's alone.
export function isModelText(said: SaidText): boolean {
  return said.isFromThread && !said.text.includes(OUTSIDE_MARK);
}
