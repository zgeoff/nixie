import type { TurnInputLogConfig, TurnInputRole } from '../turn-input-log-config-schema';
import { pickCaptureSource } from './pick-capture-source';

export type CapturePlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'miss' }
  | { readonly kind: 'capture'; readonly name: string; readonly directory: string };

export interface CapturePlanInput {
  readonly config: TurnInputLogConfig | null;
  readonly isOn: boolean;
  readonly role: TurnInputRole;
  readonly profile: { readonly baseURL: string };
  readonly answers: ReadonlyMap<string, boolean>;
}

export function pickCapturePlan(input: CapturePlanInput): CapturePlan {
  const config = input.config;

  if (config === null || !input.isOn || !config.roles.some((role) => role === input.role)) {
    return { kind: 'none' };
  }

  const picked = pickCaptureSource(config.sources, input.profile.baseURL);

  if (picked === null || input.answers.get(picked.name) !== true) {
    return { kind: 'miss' };
  }

  return { kind: 'capture', name: picked.name, directory: picked.source.directory };
}
