import { z } from 'zod';

const text = z.string().optional();

const count = z
  .string()
  .regex(/^[1-9]\d{0,5}$/u, 'must be how many snapshots to keep, such as 24')
  .transform(Number);

const pollMs = z.coerce
  .number('must be how many seconds the loop waits, such as 60')
  .positive('must be how many seconds the loop waits, such as 60')
  .transform((seconds) => Math.round(seconds * 1000));

export const jobEnvSchema = z.object({
  NIXIE_BACKUP_DIR: text,
  NIXIE_FILES_DIR: text,
  NIXIE_BACKUP_RESTIC: z.string().default('restic'),
  NIXIE_BACKUP_DATA_REPOSITORY: text,
  NIXIE_BACKUP_DATA_PASSWORD: text,
  NIXIE_BACKUP_KEY_REPOSITORY: text,
  NIXIE_BACKUP_KEY_PASSWORD: text,
  NIXIE_BACKUP_POLL_SECONDS: pollMs.default(60_000),
  NIXIE_BACKUP_KEEP_HOURLY: count.default(24),
  NIXIE_BACKUP_KEEP_DAILY: count.default(7),
  NIXIE_BACKUP_KEEP_WEEKLY: count.default(4),
  NIXIE_BACKUP_KEEP_MONTHLY: count.default(6),
});
