import { z } from 'zod';
import { refusals } from '../operations/constants.ts';

export const editRefusal = z.discriminatedUnion('kind', [
  refusals.stale,
  refusals.missing,
  refusals.unchanged,
  refusals.nameTaken,
  refusals.badWidget,
  refusals.invalidPath,
  refusals.noFile,
  refusals.pathTaken,
  refusals.noMatch,
  refusals.noOriginal,
  refusals.tooLarge,
]);
