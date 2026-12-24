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

// What the tab's window shows, or one part of it.
export async function takePicture(page: Page, clip?: PictureClip): Promise<Picture> {
  const bytes = await page.screenshot({
    type: 'png',
    timeout: PICTURE_LIMIT_MS,
    ...(clip === undefined ? {} : { clip }),
  });

  return readPicture(bytes);
}

// A PNG holds its width and height at these places of its first chunk.
export function readPicture(bytes: Buffer): Picture {
  return {
    base64: bytes.toString('base64'),
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}
