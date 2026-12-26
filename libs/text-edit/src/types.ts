export interface TextChange {
  readonly find: string;
  readonly replace: string;

  // Replaces every match. Left out, find has to match exactly once.
  readonly all?: boolean | undefined;
}

export interface TextEdit {
  // the whole new text, alone
  readonly body?: string | undefined;

  // each applies to the result of the one before it
  readonly changes?: readonly TextChange[] | undefined;

  // added at the end, after the changes
  readonly append?: string | undefined;
}

// change is the place in changes of the one that failed, from 0.
export type TextEditRefusal =
  | { readonly kind: 'body-and-changes' }
  | { readonly kind: 'no-match'; readonly change: number }
  | { readonly kind: 'many-matches'; readonly change: number; readonly count: number }
  | { readonly kind: 'too-long' };

export type TextEditResult =
  | { readonly kind: 'edited'; readonly text: string }
  | { readonly kind: 'refused'; readonly refusal: TextEditRefusal };
