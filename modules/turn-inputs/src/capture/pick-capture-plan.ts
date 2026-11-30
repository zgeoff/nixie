import type { ModelRole } from '@heynixie/models';
import type { HarnessID } from '@heynixie/wire/guest';
import { harnessCapabilities } from '@heynixie/wire/guest';
import type { TurnInputLogConfig } from '../turn-input-log-config-schema';
import { pickCaptureSource } from './pick-capture-source';

export type CapturePlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'miss' }
  | { readonly kind: 'capture'; readonly name: string; readonly directory: string };

export interface CapturePlanInput {
  readonly config: TurnInputLogConfig | null;
  readonly isOn: boolean;
  readonly role: ModelRole;
  readonly profile: { readonly harness: HarnessID; readonly baseURL: string };
  readonly answers: ReadonlyMap<string, boolean>;
}

// A step on a harness that lacks the input-capture capability has no capture, because the harness is
// not known to keep the tag segment.
export function pickCapturePlan(input: CapturePlanInput): CapturePlan {
  const config = input.config;

  if (config === null || !input.isOn || !config.roles.some((role) => role === input.role)) {
    return { kind: 'none' };
  }

  const picked = pickCaptureSource(config.sources, input.profile.baseURL);

  if (
    picked === null ||
    !harnessCapabilities[input.profile.harness].has('input-capture') ||
    input.answers.get(picked.name) !== true
  ) {
    return { kind: 'miss' };
  }

  return { kind: 'capture', name: picked.name, directory: picked.source.directory };
}
