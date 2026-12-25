// The name of a fetched picture's file: the last part of its address, with the ending of what nixie
// keeps.
export function pickPictureName(url: string, mediaType: 'image/png' | 'image/jpeg'): string {
  const last = URL.parse(url)?.pathname.split('/').at(-1) ?? '';
  const name = tryDecode(last).replace(/\.[a-z0-9]{1,5}$/iu, '');

  return `${name === '' ? 'picture' : name}.${mediaType === 'image/png' ? 'png' : 'jpg'}`;
}

function tryDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
