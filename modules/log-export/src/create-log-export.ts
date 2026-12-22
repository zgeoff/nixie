import { defineFeature } from '@heynixie/kernel';
import { buildExportLog } from './build-export-log.ts';
import type { LogExportOptions } from './types.ts';

// Writes the whole log to one new file, with each text opened and every secret left out.
export function createLogExport(options: LogExportOptions) {
  const kit = defineFeature<object>()({ name: 'log', subjects: {}, migrations: [] });

  return kit.feature({ operations: { 'log.export': buildExportLog(kit, options) } });
}
