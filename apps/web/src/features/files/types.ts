export type FileKind = 'image' | 'other';

// The address of the page. No kind lists every file.
export interface FilesSearch {
  readonly kind?: FileKind;
}

export interface NamedFile {
  readonly id: string;
  readonly name: string;
}
