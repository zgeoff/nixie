export const COPY_SUBJECT_TYPE = 'models.copy';

export const COPY_KINDS = {
  staged: 'models.copy-staged',
  kept: 'models.copy-kept',
  dropped: 'models.copy-dropped',
  removed: 'models.copy-removed',
} as const;

export const HOUR_MS = 60 * 60_000;
export const DAY_MS = 24 * HOUR_MS;
