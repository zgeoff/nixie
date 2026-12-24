import type { OutputOf } from '@heynixie/contract';

type ReadInstructions = OutputOf<'instructions.read'>;

export type PromptRead = Extract<ReadInstructions, { readonly parts: unknown }>;

export type PromptVersion = OutputOf<'instructions.versions'>['versions'][number];

// One text of a prompt as the page shows it: a part, the layout, or the persona.
export interface ShownText {
  // null for the persona, which has no parts
  readonly part: string | null;
  readonly label: string;

  // null for a part that this nixie no longer has, and for the persona
  readonly builtIn: string | null;
  readonly yours: string | null;
  readonly values: readonly string[];
}

// What you are writing in place of one text, against the version that the page showed.
export interface TextDraft {
  readonly text: string;
  readonly base: number | null;
}
