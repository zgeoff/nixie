import { match } from 'ts-pattern';
import type { PictureNotice } from '../turn/pick-picture-plan.ts';

// What the model reads once nixie left pictures out, so it never answers from one it can't see.
export function renderPictureNotice(notice: Pick<PictureNotice, 'leftOut' | 'oversized'>): string {
  const isOne = notice.leftOut === 1;
  const older = notice.oversized === null ? 'older ' : '';
  const pictures = isOne ? `1 ${older}picture` : `${String(notice.leftOut)} ${older}pictures`;

  const reason = match(notice.oversized)
    .with(null, () => 'To keep this conversation within its picture limit,')
    .with(
      'message',
      () => 'A message held more pictures than one request to this model carries, so',
    )
    .with(
      'result',
      () => "A tool's result held more pictures than one request to this model carries, so",
    )
    .exhaustive();

  return `${reason} nixie left out ${pictures}. You can no longer see ${isOne ? 'it' : 'them'}: a marker stands where each one was, with the file's ID.`;
}
