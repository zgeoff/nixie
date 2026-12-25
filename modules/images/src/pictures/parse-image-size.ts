import invariant from 'tiny-invariant';
import type { PixelSize } from '../types.ts';

// Reads a stored size, such as 1024x768.
export function parseImageSize(size: string): PixelSize {
  const groups = /^(?<width>[1-9]\d*)x(?<height>[1-9]\d*)$/u.exec(size)?.groups;

  invariant(groups !== undefined, 'a stored size is a width and a height');

  return { width: Number(groups['width']), height: Number(groups['height']) };
}
