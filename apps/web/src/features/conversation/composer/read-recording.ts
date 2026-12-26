// The recording as you picked it. It throws for one that this browser can't decode.
export async function readRecording(file: File): Promise<File> {
  const url = URL.createObjectURL(file);

  const player = new Audio();

  const opened = Promise.withResolvers<File>();

  player.addEventListener('loadedmetadata', () => {
    opened.resolve(file);
  });

  player.addEventListener('error', () => {
    opened.reject(new Error('the browser cannot decode the recording'));
  });

  player.preload = 'metadata';

  player.setAttribute('src', url);

  try {
    return await opened.promise;
  } finally {
    URL.revokeObjectURL(url);
  }
}
