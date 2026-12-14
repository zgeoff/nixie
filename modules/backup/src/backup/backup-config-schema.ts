import { z } from 'zod';

export interface BackupConfig {
  readonly isEnabled: boolean;
  readonly intervalMs: number;
}

export const backupConfigSchema = z
  .strictObject({
    enabled: z
      .boolean()
      .default(true)
      .describe(
        'Back up every project and its revision history. Before enabling backups, check where the backup job sends data (NIXIE_BACKUP_DATA_REPOSITORY) and keys (NIXIE_BACKUP_KEY_REPOSITORY), including any offsite destinations.',
      ),
    interval_minutes: z.number().positive().default(60),
  })
  .transform((config): BackupConfig => ({
    isEnabled: config.enabled,
    intervalMs: Math.max(1, Math.round(config.interval_minutes * 60_000)),
  }));
