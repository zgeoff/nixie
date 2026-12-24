import type { InvalidInput } from '@heynixie/kernel';
import type { TextEdit, TextEditRefusal } from '@heynixie/text-edit';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import type { PromptSafety } from '../types.ts';

// What an edit does to one text: new words for it, or the built-in ones again.
export type PromptChange = TextEdit | 'reset';

export interface PromptEditRequest {
  readonly prompt: string;

  // null for the persona, which has none
  readonly part: string | null;
  readonly change: PromptChange;
}

// What the edit works on: the prompt as it is, and as it was at the version that the edit names.
export interface PromptEditBase {
  readonly now: { readonly version: number; readonly body: PromptBody } | null;

  // null for a prompt that had no change yet, and unknown for a version that would not open
  readonly read: PromptBody | 'unknown' | null;
}

export type PromptEditRefusal =
  | { readonly kind: 'stale'; readonly current: number | null }
  | { readonly kind: 'unchanged' }
  | Exclude<TextEditRefusal, { readonly kind: 'body-and-changes' }>
  | { readonly kind: 'issues'; readonly issues: readonly InvalidInput[] };

// The body has no reason yet, which the caller adds.
export type EditedPromptBody =
  | { readonly kind: 'persona'; readonly text: string }
  | {
      readonly kind: 'override';
      readonly prompt: string;
      readonly parts: Readonly<Record<string, string>>;
      readonly template: string | null;
    };

export type PromptEdit =
  | {
      readonly kind: 'edited';
      readonly body: EditedPromptBody;

      // The issues that are left, none of which the edit brought.
      readonly issues: readonly InvalidInput[];
      readonly safety: PromptSafety | null;
    }
  | { readonly kind: 'refused'; readonly refusal: PromptEditRefusal };
