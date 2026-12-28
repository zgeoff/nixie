import { toExactOptional } from '@zgeoff/std';
import type { NixieEnvSettings } from '../types.ts';
import { isThisMachineAlone } from './is-this-machine-alone.ts';
import { pickLoopSettings } from './pick-loop-settings.ts';
import { pickMailSettings } from './pick-mail-settings.ts';
import type { NixieMailSettings } from './pick-mail-settings.ts';
import { pickMemorySettings } from './pick-memory-settings.ts';
import { pickModelSettings } from './pick-model-settings.ts';
import type { NixieModelSettings } from './pick-model-settings.ts';
import { pickNetworkSettings } from './pick-network-settings.ts';
import type { NetworkSettings } from './pick-network-settings.ts';
import { pickRuleSettings } from './pick-rule-settings.ts';
import { pickTextsSettings } from './pick-texts-settings.ts';
import type { TextsSettings } from './pick-texts-settings.ts';
import { pickWakeSettings } from './pick-wake-settings.ts';
import { pickWebSettings } from './pick-web-settings.ts';
import type { NixieWebSettings } from './pick-web-settings.ts';
import type { NixiePlanOptions, RuleSettings } from './types.ts';

interface BackupSettings {
  // The folder nixie shares with the backup job.
  readonly folder: string;
  readonly everyMs: number;
}

interface RequestCopiesSettings {
  // The folder that the copies of model requests go in, sealed.
  readonly folder: string;

  // Whether nixie keeps copies until the user turns them on or off.
  readonly startsOn: boolean;

  // How long a copy stays, and the room that all of them may take.
  readonly days: number;
  readonly bytes: number;
}

interface NixieServeSettings {
  // 0 picks a free port.
  readonly port: number;

  // The IP address that the server listens on.
  readonly hostname: string;

  // The address that browsers open. Null takes this machine's own, at the port nixie serves on.
  readonly origin: string | null;
}

// These reach the host plan under the plan's own names. Each is left out when unset, and an install
// leaves them all out.
type PlanSettings = Pick<
  NixiePlanOptions,
  | 'ownerName'
  | 'wakeAfterMs'
  | 'passkeyWindowMinutes'
  | 'loop'
  | 'keyWarnDays'
  | 'taskRunners'
  | 'memory'
  | 'maxNotes'
  | 'noteChars'
  | 'remindersMinGapMinutes'
  | 'codingSettings'
  | 'noticePresenceSeconds'
  | 'noticeBatchSeconds'
  | 'displayCurrency'
  | 'ratesURL'
  | 'walletConversionMargin'
  | 'mcp'
  | 'screensPackageRegistry'
  | 'projectsProjectBytes'
  | 'projectsTotalBytes'
  | 'google'
  | 'wakes'
>;

export interface NixieSettings extends PlanSettings {
  readonly dataPath: string;
  readonly rootKeyPath: string;
  readonly homeZone: string;

  // How long nixie must have been off before the assistant hears of it. Left out, 10 minutes.
  readonly outageNoticeMinutes?: number;

  // Null runs the host with no server, as when NIXIE_PORT is unset.
  readonly serve: NixieServeSettings | null;

  // The file of the tokens that a dashboard or a probe reads with. Null takes none, and install never
  // reads it.
  readonly readerTokensPath: string | null;

  // Null runs no turn, as when no sandbox setting is set, and install never reads it.
  readonly model: NixieModelSettings | null;

  // The folder of the pinned search model. Null runs search on keywords alone, and install never
  // reads it.
  readonly encoderDir: string | null;

  // The folder the files' sealed bytes go in. Null keeps them in the store, and install never
  // reads it.
  readonly filesDir: string | null;

  // Null makes no backups. Install never reads it.
  readonly backup: BackupSettings | null;

  // Left out, nixie offers to keep no copies of model requests.
  readonly requestCopies?: RequestCopiesSettings;

  // The file that holds the key of the solver, whose site is the solver host. Left out, every challenge
  // of a page goes to the user, and install never reads it.
  readonly solverKeyPath?: string;

  // The language that sites see on the computer. Left out, the browser's own.
  readonly computerLocale?: string;

  // How long a take-over of the computer lasts with no input, and how long an ask for one stands.
  // Each one left out takes the computer's own default.
  readonly handBackAfterMs?: number;
  readonly handOverLapsesAfterMs?: number;

  // How long a sign-up stays unfinished before the user is told, and how many pages of failed fills
  // nixie keeps. Each one left out takes nixie's own default.
  readonly vaultPendingNoticeAfterMs?: number;
  readonly vaultDumpsKept?: number;

  // How nixie suggests rules, and how long mandates and cards last.
  readonly ruleSettings: RuleSettings;

  // What nixie's network may reach. Install reaches nothing, so it reads none of it.
  readonly network: NetworkSettings;

  // Install never asks the phone provider for texts, so it reads none of it.
  readonly texts: TextsSettings;

  // What web search and fetch run with. Install reads none of it.
  readonly web: NixieWebSettings;

  // What the mailbox runs with. Install never reads it.
  readonly mail: NixieMailSettings;
}

export type PickedSettings =
  | { readonly kind: 'picked'; readonly settings: NixieSettings }
  | { readonly kind: 'usage'; readonly issue: string | null }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

const MINUTE_MS = 60_000;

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

  const homeZone = settings.NIXIE_OWNER_ZONE;
  const wakeAfterMs = settings.NIXIE_WAKE_AFTER;

  if (command === 'install') {
    return {
      kind: 'picked',
      settings: {
        dataPath,
        rootKeyPath,
        homeZone,
        serve: null,
        readerTokensPath: null,
        model: null,
        encoderDir: null,
        filesDir: null,
        backup: null,
        network: pickNetworkSettings({}),
        texts: pickTextsSettings({}),
        web: pickWebSettings({}),
        mail: pickMailSettings({}),
        ruleSettings: pickRuleSettings(settings),
      },
    };
  }

  const serve = pickServeSettings(settings);

  if (serve !== null && serve.origin === null && !isThisMachineAlone(serve.hostname)) {
    return {
      kind: 'refused',
      reason: 'no-origin',
      detail:
        'NIXIE_LISTEN lets other machines reach nixie, so set NIXIE_ORIGIN to the https address your browser opens, or unset NIXIE_LISTEN',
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
        'NIXIE_WAKE_AFTER wakes the model, so set NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH and NIXIE_MODEL_IMAGE too, or unset NIXIE_WAKE_AFTER',
    };
  }

  const codingSettings = toExactOptional({
    toolWaitMs: settings.NIXIE_CODING_TOOL_WAIT_MS,
    wakeStarted: settings.NIXIE_CODING_WAKE_STARTED,
    wakeJoined: settings.NIXIE_CODING_WAKE_JOINED,
  });

  const loop = pickLoopSettings(settings);

  if (loop.kind === 'invalid') {
    return { kind: 'usage', issue: loop.issue };
  }

  const wakes = pickWakeSettings(settings);

  if (wakes.kind === 'invalid') {
    return { kind: 'usage', issue: wakes.issue };
  }

  const google = toExactOptional({
    gmailPollIntervalMs: settings.NIXIE_GOOGLE_GMAIL_POLL_INTERVAL,
    breakNoticeMs: settings.NIXIE_GOOGLE_BREAK_NOTICE,
  });

  const solver = settings.NIXIE_CAPTCHA_SOLVER;
  const solverKeyPath = settings.NIXIE_CAPTCHA_SOLVER_KEY_PATH;

  if ((solver === undefined) !== (solverKeyPath === undefined)) {
    const [set, missing] =
      solver === undefined
        ? (['NIXIE_CAPTCHA_SOLVER_KEY_PATH', 'NIXIE_CAPTCHA_SOLVER'] as const)
        : (['NIXIE_CAPTCHA_SOLVER', 'NIXIE_CAPTCHA_SOLVER_KEY_PATH'] as const);

    return {
      kind: 'refused',
      reason: 'captcha-solver',
      detail: `${set} is set, so set ${missing} too, or unset ${set}`,
    };
  }

  const computerLocale = settings.NIXIE_COMPUTER_LOCALE;
  const handBackMinutes = settings.NIXIE_COMPUTER_IDLE_HAND_BACK_MINUTES;
  const handOverMinutes = settings.NIXIE_COMPUTER_HANDOVER_EXPIRY_MINUTES;
  const vaultPendingNoticeAfterMs = settings.NIXIE_VAULT_PENDING_NOTICE_AFTER;
  const vaultDumpsKept = settings.NIXIE_VAULT_DUMPS_KEPT;
  const ownerName = settings.NIXIE_OWNER_NAME;
  const outageNoticeMinutes = settings.NIXIE_OUTAGE_NOTICE_MINUTES;
  const passkeyWindowMinutes = settings.NIXIE_PASSKEY_WINDOW_MINUTES;
  const keyWarnDays = settings.NIXIE_KEY_WARN_DAYS;
  const taskRunners = settings.NIXIE_TASKS_RUNNERS;
  const maxNotes = settings.NIXIE_NOTEBOOK_MAX_NOTES;
  const noteChars = settings.NIXIE_NOTEBOOK_NOTE_CHARS;
  const remindersMinGapMinutes = settings.NIXIE_REMINDERS_MIN_GAP_MINUTES;
  const displayCurrency = settings.NIXIE_DISPLAY_CURRENCY;
  const ratesURL = settings.NIXIE_RATES_URL;

  const mcp = toExactOptional({
    listingTimeoutSeconds: settings.NIXIE_MCP_LISTING_TIMEOUT_SECONDS,
    resultTextChars: settings.NIXIE_MCP_RESULT_TEXT_CHARS,
    toolOverrides: settings.NIXIE_MCP_TOOL_OVERRIDES,
  });

  const filesDir = settings.NIXIE_FILES_DIR ?? null;
  const memory = pickMemorySettings(settings);

  return {
    kind: 'picked',
    settings: {
      dataPath,
      rootKeyPath,
      homeZone,
      serve,
      readerTokensPath: settings.NIXIE_READER_TOKENS ?? null,
      model: model.kind === 'set' ? model.settings : null,
      encoderDir: settings.NIXIE_ENCODER_DIR ?? null,
      filesDir,
      backup: pickBackupSettings(settings),
      ...pickRequestCopies(settings),
      network: pickNetworkSettings(settings),
      texts: pickTextsSettings(settings),
      ...(outageNoticeMinutes === undefined ? {} : { outageNoticeMinutes }),
      web: pickWebSettings(settings),
      mail: pickMailSettings(settings),
      ...(passkeyWindowMinutes === undefined ? {} : { passkeyWindowMinutes }),
      ruleSettings: pickRuleSettings(settings),
      ...(Object.keys(google).length === 0 ? {} : { google }),
      ...(Object.keys(wakes.wakes).length === 0 ? {} : { wakes: wakes.wakes }),
      ...(solverKeyPath === undefined ? {} : { solverKeyPath }),
      ...(computerLocale === undefined ? {} : { computerLocale }),
      ...(handBackMinutes === undefined ? {} : { handBackAfterMs: handBackMinutes * MINUTE_MS }),
      ...(handOverMinutes === undefined
        ? {}
        : { handOverLapsesAfterMs: handOverMinutes * MINUTE_MS }),
      ...(vaultPendingNoticeAfterMs === undefined ? {} : { vaultPendingNoticeAfterMs }),
      ...(vaultDumpsKept === undefined ? {} : { vaultDumpsKept }),
      ...(Object.keys(loop.loop).length === 0 ? {} : { loop: loop.loop }),
      ...(keyWarnDays === undefined ? {} : { keyWarnDays }),
      ...(ownerName === undefined ? {} : { ownerName }),
      ...(wakeAfterMs === undefined ? {} : { wakeAfterMs }),
      ...(taskRunners === undefined ? {} : { taskRunners }),
      ...(memory === null ? {} : { memory }),
      ...(maxNotes === undefined ? {} : { maxNotes }),
      ...(noteChars === undefined ? {} : { noteChars }),
      ...(remindersMinGapMinutes === undefined ? {} : { remindersMinGapMinutes }),
      ...(Object.keys(mcp).length === 0 ? {} : { mcp }),
      ...(Object.keys(codingSettings).length === 0 ? {} : { codingSettings }),
      ...(displayCurrency === undefined ? {} : { displayCurrency }),
      ...(ratesURL === undefined ? {} : { ratesURL }),
      ...toExactOptional({
        walletConversionMargin: settings.NIXIE_WALLET_CONVERSION_MARGIN,
        noticePresenceSeconds: settings.NIXIE_NOTICE_PRESENCE_SECONDS,
        noticeBatchSeconds: settings.NIXIE_NOTICE_BATCH_SECONDS,
        screensPackageRegistry: settings.NIXIE_SCREENS_PACKAGE_REGISTRY,
        projectsProjectBytes: settings.NIXIE_PROJECTS_PROJECT_BYTES,
        projectsTotalBytes: settings.NIXIE_PROJECTS_TOTAL_BYTES,
      }),
    },
  };
}

function pickServeSettings(settings: NixieEnvSettings): NixieServeSettings | null {
  const port = settings.NIXIE_PORT;

  return port === undefined
    ? null
    : {
        port,
        hostname: settings.NIXIE_LISTEN ?? '127.0.0.1',
        origin: settings.NIXIE_ORIGIN ?? null,
      };
}

const DEFAULT_BACKUP_EVERY_MS = 60 * 60 * 1000;

function pickBackupSettings(settings: NixieEnvSettings): BackupSettings | null {
  const folder = settings.NIXIE_BACKUP_DIR;
  const everyMs = settings.NIXIE_BACKUP_EVERY ?? DEFAULT_BACKUP_EVERY_MS;

  return folder === undefined || everyMs === 'off' ? null : { folder, everyMs };
}

const DEFAULT_COPY_DAYS = 7;
const DEFAULT_COPY_BYTES = 2 * 1024 ** 3;

function pickRequestCopies(settings: NixieEnvSettings): Pick<NixieSettings, 'requestCopies'> {
  const folder = settings.NIXIE_REQUEST_COPIES_DIR;
  const kept = settings.NIXIE_REQUEST_COPIES;

  return folder === undefined || kept === undefined
    ? {}
    : {
        requestCopies: {
          folder,
          startsOn: kept === 'always',
          days: settings.NIXIE_REQUEST_COPIES_DAYS ?? DEFAULT_COPY_DAYS,
          bytes: settings.NIXIE_REQUEST_COPIES_BYTES ?? DEFAULT_COPY_BYTES,
        },
      };
}
