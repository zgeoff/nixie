import { expect, test } from 'bun:test';
import { renderFileMarkers } from './render-file-markers.ts';

test('it marks each picture, recording and other file, counting each kind apart', () => {
  const markers = renderFileMarkers(
    [
      { name: 'bean.png', mediaType: 'image/png', bytes: 8, durationMs: null },
      { name: 'wind & "rain".mp3', mediaType: 'audio/mpeg', bytes: 8, durationMs: 83_000 },
      { name: 'pea.png', mediaType: 'image/png', bytes: 8, durationMs: null },
      { name: 'beds.csv', mediaType: 'text/csv', bytes: 120, durationMs: null },
    ],
    'k3f9',
  );

  expect(markers).toStrictEqual([
    '<dropped-image id="k3f9-1" n="1"/>',
    '<dropped-audio id="k3f9-2" n="1" name="wind &amp; &quot;rain&quot;.mp3" duration="1:23"/>',
    '<dropped-image id="k3f9-3" n="2"/>',
    '<dropped-file id="k3f9-4" n="1" name="beds.csv" type="text/csv" bytes="120"/>',
  ]);
});
