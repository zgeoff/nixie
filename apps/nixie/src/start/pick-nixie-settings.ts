import { INVALID_SETTING } from '../config/constants.ts';
import { pickModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieModelSettings } from '../model-guest/pick-model-settings.ts';
import type { NixieEnvSettings } from '../types.ts';
import type { NixiePlanOptions } from './build-nixie.ts';
import { pickDeniedRanges } from './pick-denied-ranges.ts';

export interface NixieServeSettings {
  // 0 picks a free port.
  readonly port: number;

  // The folder of the web client's build. Unset, nixie serves the API alone.
  readonly webDir?: string;
}

// The owner name and the idle wake reach the host plan under the plan's own names. Each is left out
// when unset, and an install leaves both out.
export interface NixieSettings extends Pick<NixiePlanOptions, 'ownerName' | 'wakeAfterMs'> {
  readonly dataPath: string;
  readonly rootKeyPath: string;
  readonly zone: string;

  // Null runs the host with no server, as when NIXIE_PORT is unset.
  readonly serve: NixieServeSettings | null;

  // Null runs no turn, as when NIXIE_MODEL_API is unset, and install never reads it.
  readonly model: NixieModelSettings | null;

  // The folder of the pinned search model. Null runs search on keywords alone, and install never
  // reads it.
  readonly encoderDir: string | null;

  // The folder the files' sealed bytes go in. Null keeps them in the store, and install never
  // reads it.
  readonly filesDir: string | null;

  // The addresses and networks nixie's network never reaches. Install reaches nothing, and denies
  // none.
  readonly deniedRanges: readonly string[];
}

export type PickedSettings =
  | { readonly kind: 'picked'; readonly settings: NixieSettings }
  | { readonly kind: 'usage'; readonly issue: string | null }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// Each setting a start would ignore because this build wires nothing that reads it. Install runs
// none of them, so only start refuses them.
const UNWIRED_START_SETTINGS = ['NIXIE_DEFINITIONS_DIR'] as const;
const DEFAULT_ZONE = 'UTC';

// What install and start run with, from the parsed environment. Each command checks only the
// settings it reads, in a fixed order.
export function pickNixieSettings(
  settings: NixieEnvSettings,
  command: 'install' | 'start',
): PickedSettings {
  const dataPath = settings.NIXIE_DATA_PATH;
  const rootKeyPath = settings.NIXIE_ROOT_KEY_PATH;

  if (dataPath === undefined || rootKeyPath === undefined) {
    return { kind: 'usage', issue: null };
  }

  const zone = settings.NIXIE_OWNER_ZONE ?? DEFAULT_ZONE;

  if (zone === INVALID_SETTING) {
    return {
      kind: 'usage',
      issue: 'NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
    };
  }

  const wakeAfterMs = settings.NIXIE_WAKE_AFTER;

  if (wakeAfterMs === INVALID_SETTING) {
    return {
      kind: 'usage',
      issue: 'NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h',
    };
  }

  if (command === 'install') {
    return {
      kind: 'picked',
      settings: {
        dataPath,
        rootKeyPath,
        zone,
        serve: null,
        model: null,
        encoderDir: null,
        filesDir: null,
        deniedRanges: [],
      },
    };
  }

  if (settings.NIXIE_OWNER_TOKEN_PATH !== undefined) {
    return {
      kind: 'refused',
      reason: 'owner-token',
      detail:
        'nixie signs browsers in with enrolment codes now; unset NIXIE_OWNER_TOKEN_PATH, set NIXIE_PORT to serve, and run nixie enrol-code for a code',
    };
  }

  const unwired = UNWIRED_START_SETTINGS.filter((name) => settings[name] !== undefined);

  if (unwired.length > 0) {
    return {
      kind: 'refused',
      reason: 'not-wired',
      detail: `this build reads none of these yet; unset ${unwired.join(', ')}`,
    };
  }

  const model = pickModelSettings(settings);

  if (model.kind === 'invalid') {
    return { kind: 'refused', reason: 'model', detail: model.issue };
  }

  if (wakeAfterMs !== undefined && model.kind !== 'set') {
    return {
      kind: 'usage',
      issue:
        "NIXIE_WAKE_AFTER wakes the model, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_WAKE_AFTER",
    };
  }

  const serve = pickServeSettings(settings);
  const ownerName = settings.NIXIE_OWNER_NAME;

  if (serve === 'invalid-port') {
    return { kind: 'usage', issue: 'NIXIE_PORT must be a port number' };
  }

  const denied = pickDeniedRanges(settings);

  if (denied.kind === 'invalid') {
    return { kind: 'refused', reason: 'network', detail: denied.issue };
  }

  return {
    kind: 'picked',
    settings: {
      dataPath,
      rootKeyPath,
      zone,
      serve,
      model: model.kind === 'set' ? model.settings : null,
      encoderDir: settings.NIXIE_ENCODER_DIR ?? null,
      filesDir: settings.NIXIE_FILES_DIR ?? null,
      deniedRanges: denied.ranges,
      ...(ownerName === undefined ? {} : { ownerName }),
      ...(wakeAfterMs === undefined ? {} : { wakeAfterMs }),
    },
  };
}

function pickServeSettings(settings: NixieEnvSettings): NixieServeSettings | 'invalid-port' | null {
  const port = settings.NIXIE_PORT;

  if (port === undefined) {
    return null;
  }

  if (port === INVALID_SETTING) {
    return 'invalid-port';
  }

  const webDir = settings.NIXIE_WEB_DIR;

  return { port, ...(webDir === undefined ? {} : { webDir }) };
}
