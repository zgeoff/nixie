import { expect, test } from 'bun:test';
import { pickImagePreview } from './pick-image-preview';

test.each([
  { limit: 8, fits: true, title: 'fits exactly' },
  { limit: 7, fits: false, title: 'exceeds the limit by one byte' },
  { limit: undefined, fits: true, title: 'has no separate preview limit' },
])('#pickImagePreview checks a padded base64 image that $title', (row) => {
  const image = { mediaType: 'image/png', bytes: new Uint8Array(4) };
  const preview = pickImagePreview({ kind: 'image', image, width: 1, height: 1 }, row.limit);
  const expected = row.fits ? image : null;

  expect(preview).toStrictEqual(expected);
});

test('#pickImagePreview omits an unreadable picture', () => {
  const preview = pickImagePreview({ kind: 'unreadable', reason: 'Invalid header' }, 8);

  expect(preview).toBeNull();
});
