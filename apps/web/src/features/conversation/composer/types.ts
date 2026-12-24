import type { PastedSpan } from '../../../system/unsent/types.ts';

export type SpanSource = 'typed' | PastedSpan['source'];

// One part of the text, in the units that the browser counts a selection in.
export interface Span {
  readonly start: number;
  readonly end: number;
  readonly source: SpanSource;
}

// A text with how each part of it came in.
export interface MarkedText {
  readonly text: string;
  readonly spans: readonly Span[];
}

// The text in the box.
export interface SpanState extends MarkedText {
  // Whether pasted or dropped text was ever in the box. An undo can bring it back, also after a send.
  readonly hadOthersWords: boolean;

  // Set while an input method has a marked part out of the box, which it puts back changed.
  readonly hasTakenOthersWords?: true;
}

// What the browser said it is about to do, just before the text changed.
export interface PendingInput {
  // restored for an undo or a redo, which brings back typed and pasted text alike
  readonly source: SpanSource | 'restored';

  readonly selection: InputSelection;

  // How an input method or a spelling fix goes about it: over the word that stands there, or by taking
  // the word out first and then putting it back.
  readonly rewrite: 'over' | 'take-out' | 'put-back' | null;
}

export interface InputSelection {
  readonly start: number;
  readonly end: number;

  // a delete to the left of the cursor
  readonly backward: boolean;
}

export interface AttachedFile {
  readonly id: string;
  readonly kind: 'picture' | 'recording';
  readonly file: File;
}

// A message that you have not sent yet.
export interface Draft extends SpanState {
  readonly files: readonly AttachedFile[];
}

// A message as it goes out, with no blank space that you typed around it.
export interface ComposedMessage {
  readonly text: string;
  readonly pasted: readonly PastedSpan[];
  readonly files: readonly File[];
}
