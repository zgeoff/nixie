import { field } from '@heynixie/kernel';
import type { MomentID } from './types.ts';

const momentID = field.id('moments.moment');

// An ID from the feature's own tables, typed as the subject that an output names.
export function toMomentID(id: string): MomentID {
  return momentID.parse(id);
}
