export interface PNGPixels {
  readonly width: number;
  readonly height: number;

  // width * height * 4 bytes, row by row: red, green, blue and alpha
  readonly rgba: Uint8Array;
}
