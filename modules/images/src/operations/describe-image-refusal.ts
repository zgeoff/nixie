import type { ImageRefusal } from './constants.ts';

export function describeImageRefusal(refusal: Pick<ImageRefusal, 'kind'>): string {
  return refusal.kind === 'no-image'
    ? 'No picture in the library has that ID.'
    : 'The picture was forgotten.';
}
