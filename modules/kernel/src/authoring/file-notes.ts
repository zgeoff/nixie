export interface ParsedFile {
  readonly value: string;

  // The rule of the field that took the value.
  readonly mediaTypes: readonly string[] | null;
  readonly maxBytes: number | null;
}

// What each field.file() does with a value while a caller parses: notes it, and refuses it when the
// caller asks what the parser makes of the input without it. A parse is synchronous.
export interface FileNotes {
  readonly found: ParsedFile[];
  readonly isRefused: (file: ParsedFile) => boolean;
}

export const fileNotes: { current: FileNotes | null } = { current: null };
