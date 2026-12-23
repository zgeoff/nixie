// A part of a picture as shares of its width and height, so whoever names it needs no pixel size. left
// and top start from 0 and stay under 1. width and height are over 0 and at most 1.
export interface PictureRegion {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PictureFit {
  // the most pixels the longer side keeps
  readonly longEdge: number;
  readonly maxBytes: number;

  // The part to show, enlarged to longEdge. A whole picture is never enlarged.
  readonly region?: PictureRegion;
}

export type FittedPicture =
  | {
      readonly kind: 'picture';
      readonly mediaType: 'image/png' | 'image/jpeg';
      readonly bytes: Uint8Array;
      readonly width: number;
      readonly height: number;
    }
  | { readonly kind: 'unreadable'; readonly reason: string }
  | { readonly kind: 'too-big'; readonly maxBytes: number };
