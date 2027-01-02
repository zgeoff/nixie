import type { InputOf, OutputOf } from '@heynixie/contract';

type ReadInstructions = OutputOf<'instructions.read'>;

export type PromptRead = Extract<ReadInstructions, { readonly parts: unknown }>;

export type PreviewDraft = Extract<
  NonNullable<InputOf<'instructions.render'>['draft']>,
  { readonly prompt: string }
>;

// What you are writing in one open editor, as the preview tries it out.
export interface PreviewEdit {
  // undefined for a text that every agent shares
  readonly agentID: string | undefined;
  readonly label: string;
  readonly draft: PreviewDraft;
}

// How an editor reaches the prompt preview of its page.
export interface PreviewJoin {
  readonly isShown: boolean;

  // Takes null once the editor closes or holds nothing new. Keep it the same between renders.
  readonly onEdit: (editor: HTMLTextAreaElement, edit: PreviewEdit | null) => void;
  readonly onOpen: () => void;
}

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
  readonly source?: { readonly version: number; readonly atMs: number };
  readonly text: string;

  // The words that the editor opened with, or null once you chose to save yours over newer ones.
  readonly start: string | null;
  readonly base: number | null;

  // your words at that version, as the page showed them, or null for none
  readonly yours: string | null;
}
