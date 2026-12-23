import { match } from 'ts-pattern';
import { pickField } from '../utils/pick-field.ts';

// Why nixie took no file, from its own sentence or from what was wrong with the bytes.
export function describeUploadRefusal(result: unknown): string {
  const sentence = pickField(result, 'sentence');

  if (typeof sentence === 'string' && sentence !== '') {
    return sentence;
  }

  return match(pickField(result, 'kind'))
    .with('not-what-it-said', () => 'A file is not of the type its name says.')
    .with('unreadable', () => 'A file does not open as a picture or a recording.')
    .with('empty', () => 'A file is empty.')
    .with('too-big', () => 'A file is too big.')
    .with('too-long', () => 'A recording is too long.')
    .otherwise(() => 'nixie refused a file.');
}
