import type { PartHiding } from '../types.ts';

// The bytes that may stand at one place, as latin1 characters.
export type ByteChoice = string;

// One part of a form, such as one character of the value, or a gap between two of them.
export interface FormPart {
  // Each way it may be written, byte by byte.
  readonly ways: readonly (readonly ByteChoice[])[];

  // For a part that may be left out: the most times it stands in a row. Left out, it stands once.
  readonly upTo?: number;
}

// The text that takes a value's place. It is one object per value, so naming the value later changes
// the mark of every form built before.
export interface Mark {
  readonly text: string;
}

// One way that a value is written in a text, over the bytes read as latin1.
export interface ValueForm {
  // Global, so a search sets where it starts.
  readonly pattern: RegExp;

  // What a stream reads to tell that its last bytes could begin the form. Empty for lone digits,
  // which no request carries.
  readonly parts: readonly FormPart[];

  // The most bytes the form takes.
  readonly maxLength: number;

  // Whether it finds more than the bare value only where an escape stands. The bare value is a form
  // of its own, so a scrub skips this one in a text with no escape.
  readonly isEncoded: boolean;
  readonly mark: Mark;
}

// What a scrub knows of a value beside its text.
export interface KnownAs {
  // Left out, it is looked for as text.
  readonly hide?: PartHiding | undefined;

  // The mark that names it. Left out, the value keeps the mark it has.
  readonly mark?: string | undefined;

  // A value whose mark this one takes, when that one is known, as a sign-in's token takes the mark of
  // the grant that it came from.
  readonly sameAs?: string;
}
