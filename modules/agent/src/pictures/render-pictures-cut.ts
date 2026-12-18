export interface PicturesCut {
  readonly count: number;

  // Whether one result alone held more than a request carries.
  readonly isOversized: boolean;
}

// Told after the messages that moved the cut, as v1 told it.
export function renderPicturesCut(cut: PicturesCut): string {
  const noun = cut.count === 1 ? 'image' : 'images';
  const images = `${String(cut.count)} ${cut.isOversized ? '' : 'older '}${noun}`;

  const reason = cut.isOversized
    ? "A tool's result held more images than one request to this model carries, so"
    : 'To keep this conversation within its image limit,';

  return `${reason} nixie left out ${images}. You can no longer see ${cut.count === 1 ? 'it' : 'them'}: a marker stands where each one was.`;
}
