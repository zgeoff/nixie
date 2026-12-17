import { z } from 'zod';

const meterLimitsView = z.object({
  turns: z.int().nullable(),
  dollars: z.number().nullable(),
});

export const limitSettingsView = z.object({ default: meterLimitsView, max: meterLimitsView });
