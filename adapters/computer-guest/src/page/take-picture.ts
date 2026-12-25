import type { Page } from 'playwright-core';

export interface Picture {
  readonly base64: string;
  readonly width: number;
  readonly height: number;
}

export interface PictureClip {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const PICTURE_LIMIT_MS = 10_000;

// The JPEG quality of a whole window or screen, which keeps its words sharp enough to read.
export const PICTURE_QUALITY = 80;

// What the tab's window shows as a JPEG, or one part of it as a PNG, which loses nothing.
export async function takePicture(page: Page, clip?: PictureClip): Promise<Picture> {
  const bytes = await page.screenshot({
    timeout: PICTURE_LIMIT_MS,
    ...(clip === undefined ? { type: 'jpeg', quality: PICTURE_QUALITY } : { type: 'png', clip }),
  });

  return readPicture(bytes);
}

export async function readPicture(bytes: Uint8Array): Promise<Picture> {
  const size = await new Bun.Image(bytes).metadata();

  return { base64: bytes.toBase64(), width: size.width, height: size.height };
}
