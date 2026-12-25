import type { InputOf } from '@heynixie/contract';
import type { CallsRead } from './types.ts';

// What the settings form holds, each number as you typed it.
export interface SettingsDraft {
  readonly model: string;
  readonly voice: string;
  readonly dollarsPerMinute: string;
  readonly ringsInQuietHours: boolean;
  readonly ringSeconds: string;
  readonly ringsPerHour: string;
  readonly reconnectLine: string;
  readonly allowanceLine: string;
}

type Change = InputOf<'calls.change'>;

export function toSettingsDraft(settings: CallsRead['settings']): SettingsDraft {
  return {
    model: settings.model,
    voice: settings.voice,
    dollarsPerMinute: settings.dollarsPerMinute === null ? '' : String(settings.dollarsPerMinute),
    ringsInQuietHours: settings.ringsInQuietHours,
    ringSeconds: String(settings.ringSeconds),
    ringsPerHour: String(settings.ringsPerHour),
    reconnectLine: settings.reconnectLine,
    allowanceLine: settings.allowanceLine,
  };
}

// Only what you changed, so another model still clears a price that you left alone.
export function buildSettingsChange(settings: CallsRead['settings'], draft: SettingsDraft): Change {
  const next = {
    model: draft.model,
    voice: draft.voice,
    dollarsPerMinute: draft.dollarsPerMinute === '' ? null : Number(draft.dollarsPerMinute),
    ringsInQuietHours: draft.ringsInQuietHours,
    ringSeconds: Number(draft.ringSeconds),
    ringsPerHour: Number(draft.ringsPerHour),
    reconnectLine: draft.reconnectLine,
    allowanceLine: draft.allowanceLine,
  };

  return {
    ...(next.model === settings.model ? {} : { model: next.model }),
    ...(next.voice === settings.voice ? {} : { voice: next.voice }),
    ...(next.dollarsPerMinute === settings.dollarsPerMinute
      ? {}
      : { dollarsPerMinute: next.dollarsPerMinute }),
    ...(next.ringsInQuietHours === settings.ringsInQuietHours
      ? {}
      : { ringsInQuietHours: next.ringsInQuietHours }),
    ...(next.ringSeconds === settings.ringSeconds ? {} : { ringSeconds: next.ringSeconds }),
    ...(next.ringsPerHour === settings.ringsPerHour ? {} : { ringsPerHour: next.ringsPerHour }),
    ...(next.reconnectLine === settings.reconnectLine ? {} : { reconnectLine: next.reconnectLine }),
    ...(next.allowanceLine === settings.allowanceLine ? {} : { allowanceLine: next.allowanceLine }),
  };
}
