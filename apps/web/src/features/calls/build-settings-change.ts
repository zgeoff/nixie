import type { InputOf } from '@heynixie/contract';
import type { CallsRead } from './types.ts';

// What the settings form holds, each number as you typed it.
export interface SettingsDraft {
  readonly model: string;
  readonly voice: string;
  readonly dollarsPerMinute: string;
  readonly ringSeconds: string;
  readonly reconnectLine: string;
}

type Change = InputOf<'calls.change'>;

export function toSettingsDraft(settings: CallsRead['settings']): SettingsDraft {
  return {
    model: settings.model,
    voice: settings.voice,
    dollarsPerMinute: settings.dollarsPerMinute === null ? '' : String(settings.dollarsPerMinute),
    ringSeconds: String(settings.ringSeconds),
    reconnectLine: settings.reconnectLine,
  };
}

// Only what you changed, so another model still clears a price that you left alone.
export function buildSettingsChange(settings: CallsRead['settings'], draft: SettingsDraft): Change {
  const next = {
    model: draft.model,
    voice: draft.voice,
    dollarsPerMinute: draft.dollarsPerMinute === '' ? null : Number(draft.dollarsPerMinute),
    ringSeconds: Number(draft.ringSeconds),
    reconnectLine: draft.reconnectLine,
  };

  return {
    ...(next.model === settings.model ? {} : { model: next.model }),
    ...(next.voice === settings.voice ? {} : { voice: next.voice }),
    ...(next.dollarsPerMinute === settings.dollarsPerMinute
      ? {}
      : { dollarsPerMinute: next.dollarsPerMinute }),
    ...(next.ringSeconds === settings.ringSeconds ? {} : { ringSeconds: next.ringSeconds }),
    ...(next.reconnectLine === settings.reconnectLine ? {} : { reconnectLine: next.reconnectLine }),
  };
}
