import { expect, test } from 'bun:test';
import { NOTES_OWNER, buildNotesProjection } from '../test-utils/build-notes-projection.ts';
import { buildOwnedProjections } from './build-owned-projections.ts';

test.each([0, -1, 1.5, Number.NaN])(
  'it refuses the version %p, naming the projection',
  (version) => {
    expect(() => buildOwnedProjections(NOTES_OWNER, [buildNotesProjection(version)])).toThrow(
      'the version of notes.items must be a whole number above 0',
    );
  },
);
