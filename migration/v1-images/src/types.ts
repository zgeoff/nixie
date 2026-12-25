import type { ImageImport } from '@heynixie/images/import';
import type { TableAccount } from '@heynixie/v1-import/extension';

// One v1 images row. Its bytes are the attachment at `position` of the tool result at `sequence`.
export interface V1Image {
  readonly imageID: string;
  readonly uuid: string;
  readonly sequence: number;
  readonly position: number;

  // the image an edit started from
  readonly parentID: string | null;
  readonly source: 'draw' | 'file' | 'photo';

  // the record an import came from
  readonly sourceSequence: number | null;
  readonly isPinned: boolean;
  readonly profile: string | null;
  readonly model: string | null;
  readonly size: string;
  readonly createdAtMs: number;
}

// A v1 record that names or pins an image.
export interface V1Mark {
  readonly sequence: number;
  readonly atMs: number;
  readonly imageID: string;
}

// A v1 call of a tool whose result gives back the name or the prompt of an image.
export interface V1QuotingCall {
  readonly sequence: number;

  // the record of its result, or null when v1 kept none
  readonly result: number | null;

  // whether the call itself holds a name
  readonly isNaming: boolean;
}

export interface V1ImagesSource {
  // in the order that v1 kept them
  readonly images: readonly V1Image[];

  // the call behind each tool result that holds an image, or null when the result names none
  readonly calls: ReadonlyMap<number, number | null>;

  // each oldest first
  readonly names: readonly V1Mark[];
  readonly pins: readonly V1Mark[];
  readonly quotingCalls: readonly V1QuotingCall[];
}

// What the staged history holds of one image. Its content is gone once v1 forgot it, or lost its key.
export type StagedImage =
  | { readonly kind: 'gone'; readonly reason: 'forgotten' | 'lost' }
  | {
      readonly kind: 'present';
      readonly content: Uint8Array;
      readonly prompt: string | null;

      // the v1 IDs of the images that the provider saw beside the prompt, or null when nothing says
      readonly references: readonly string[] | null;

      // the file that an import copied, as the import of code runs brought it
      readonly sourceFileID: string | null;
    };

export interface ImagesPlan {
  readonly pictures: readonly ImageImport[];
  readonly left: { readonly forgotten: number; readonly lost: number };
  readonly accounted: Readonly<Record<string, TableAccount>>;
  readonly excluded: readonly {
    readonly table: string;
    readonly rows: number;
    readonly reason: string;
  }[];
}
