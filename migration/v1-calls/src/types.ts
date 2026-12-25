import type { ConversionItem } from '@heynixie/v1-import/extension';

// What v1 held about calls, each file as its text, or null when v1 had none.
export interface V1CallsSource {
  // null for a v1 that never set the switch.
  readonly isDoNotDisturbOn: boolean | null;

  // The `voice` section of v1's config, or null with calls off.
  readonly voice: unknown;
  readonly voiceFile: string | null;
  readonly linesFile: string | null;
}

export interface CallsChange {
  readonly what: string;
  readonly input: Readonly<Record<string, unknown>>;
}

export interface CallsPlan {
  readonly changes: readonly CallsChange[];
  readonly unrepresentable: readonly ConversionItem[];
}
