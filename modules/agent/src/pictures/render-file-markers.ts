export interface MarkedFile {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: number;
  readonly durationMs: number | null;
}

// One line for each file of a message, so the model can name it. A picture and an audio file read as
// they always have, each counted among its own kind.
export function renderFileMarkers(
  files: readonly MarkedFile[],

  // Opens each marker's ID. Random, so no text written before the marker can fake it.
  id: string,
): readonly string[] {
  const counts = { image: 0, audio: 0, file: 0 };

  return files.map((file, index) => {
    const kind = pickKind(file.mediaType);

    counts[kind] += 1;

    const attributes = [
      ['id', `${id}-${String(index + 1)}`],
      ['n', String(counts[kind])],
      ...(kind === 'image' || file.name === '' ? [] : [['name', file.name]]),
      ...(kind === 'audio' && file.durationMs !== null
        ? [['duration', formatDuration(file.durationMs)]]
        : []),
      ...(kind === 'file'
        ? [
            ['type', file.mediaType],
            ['bytes', String(file.bytes)],
          ]
        : []),
    ];

    const written = attributes.map(
      ([name = '', value = '']) => `${name}="${escapeAttribute(value)}"`,
    );

    return `<dropped-${kind} ${written.join(' ')}/>`;
  });
}

function pickKind(mediaType: string): 'image' | 'audio' | 'file' {
  if (mediaType.startsWith('image/')) {
    return 'image';
  }

  return mediaType.startsWith('audio/') ? 'audio' : 'file';
}

function formatDuration(durationMs: number): string {
  const seconds = Math.round(durationMs / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');

  return hours === 0
    ? `${String(minutes)}:${rest}`
    : `${String(hours)}:${String(minutes).padStart(2, '0')}:${rest}`;
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}
