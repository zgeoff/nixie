import { LOG_LEVELS } from '@heynixie/logger';
import { isOneOf } from '@zgeoff/std';
import { z } from 'zod';
import { isTimeZone } from '../start/is-time-zone.ts';
import { parseIPNetwork } from '../start/parse-ip-network.ts';
import { parseIPRanges } from '../start/parse-ip-ranges.ts';
import { parseListenAddress } from '../start/parse-listen-address.ts';
import { parseLocalOrigins } from '../start/parse-local-origins.ts';
import { isLocale } from './is-locale.ts';
import { parseDuration } from './parse-duration.ts';
import { parseOrigin } from './parse-origin.ts';

// The most minutes that a safe integer of milliseconds holds.
const MAX_MINUTES = Math.floor(Number.MAX_SAFE_INTEGER / 60_000);
const text = z.string().optional();

const zone = buildSetting('must be an IANA time zone, such as Australia/Sydney', (value) =>
  isTimeZone(value) ? value : null,
);

const duration = buildSetting('must be a duration such as 500ms, 5s, 10m or 24h', parseDuration);

const durationOrOff = buildSetting('must be a duration such as 30m or 1h, or off', (value) =>
  value === 'off' ? value : parseDuration(value),
);

const port = buildSetting('must be a port from 1 to 65535, or 0 for any free port', (value) =>
  parseWholeNumber(value, 0, 65_535),
);

const listen = buildSetting(
  'must be the IP address to listen on, such as 0.0.0.0, with no port. NIXIE_PORT sets the port',
  parseListenAddress,
);

const origin = buildSetting(
  'must be the address your browser opens, such as https://nixie.example, with no path. It is https, or http on localhost',
  parseOrigin,
);

const contextWindow = buildSetting(
  "must be the model's context window in tokens, such as 200000",
  (value) => parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

const yesOrNo = buildSetting('must be yes or no', (value) =>
  value === 'yes' || value === 'no' ? value : null,
);

const logLevel = buildSetting('must be debug, info, warn or error', (value) =>
  isOneOf(value, LOG_LEVELS) ? value : null,
);

const ranges = buildSetting(
  'must hold addresses or networks, such as 203.0.113.4 or 10.0.0.0/8, split on commas or spaces',
  parseIPRanges,
);

const network = buildSetting('must be one network, such as 192.168.1.20/32', parseIPNetwork);

const locale = buildSetting('must be a language tag, such as en-AU', (value) =>
  isLocale(value) ? value : null,
);

const minutes = buildSetting('must be a whole number of minutes from 1, such as 30', (value) =>
  parseWholeNumber(value, 1, MAX_MINUTES),
);

const pageCount = buildSetting('must be a whole number from 1, such as 50', (value) =>
  parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

const captchaSolver = buildSetting('must be capsolver, the one service nixie knows', (value) =>
  value === 'capsolver' ? value : null,
);

const localOrigins = buildSetting(
  'must hold origins, such as http://localhost:11434, split on commas or spaces',
  parseLocalOrigins,
);

const count = buildSetting('must be a whole number from 1 to 1000', (value) =>
  parseWholeNumber(value, 1, 1000),
);

const days = buildSetting('must be a whole number of days from 1 to 36500', (value) =>
  parseWholeNumber(value, 1, 36_500),
);

const hours = buildSetting('must be a whole number of hours from 1 to 8760', (value) =>
  parseWholeNumber(value, 1, 8760),
);

// A card can be put off by 30 days at most.
const laterMinutes = buildSetting('must be a whole number of minutes from 1 to 43200', (value) =>
  parseWholeNumber(value, 1, 43_200),
);

const clockTime = buildSetting('must be a time on a 24-hour clock, such as 18:00', (value) =>
  /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value) ? value : null,
);

export const nixieEnvSchema = z.object({
  NIXIE_DATA_PATH: text,
  NIXIE_ROOT_KEY_PATH: text,
  NIXIE_OWNER_ZONE: zone.default('UTC'),
  NIXIE_OWNER_NAME: text,
  NIXIE_WAKE_AFTER: duration,
  NIXIE_LOG_LEVEL: logLevel,
  NIXIE_PORT: port,
  NIXIE_LISTEN: listen,
  NIXIE_ORIGIN: origin,
  NIXIE_READER_TOKENS: text,
  NIXIE_WEB_DIR: text,
  NIXIE_ENCODER_DIR: text,
  NIXIE_FILES_DIR: text,
  NIXIE_BACKUP_DIR: text,
  NIXIE_BACKUP_EVERY: durationOrOff,
  NIXIE_REQUEST_COPIES_DIR: text,
  NIXIE_MODEL_API: text,
  NIXIE_MODEL: text,
  NIXIE_MODEL_BASE_URL: text,
  NIXIE_MODEL_EFFORT: text,
  NIXIE_MODEL_CREDENTIAL: text,
  NIXIE_MODEL_KEY_PATH: text,
  NIXIE_MODEL_CONTEXT_WINDOW: contextWindow,
  NIXIE_MODEL_WITHIN: network,
  NIXIE_MODEL_SEES_PICTURES: yesOrNo,
  NIXIE_IMPD_URL: text,
  NIXIE_IMPD_TOKEN_PATH: text,
  NIXIE_MODEL_IMAGE: text,
  NIXIE_CODE_IMAGE: text,
  NIXIE_COMPUTER_IMAGE: text,
  NIXIE_COMPUTER_LOCALE: locale,
  NIXIE_COMPUTER_IDLE_HAND_BACK_MINUTES: minutes,
  NIXIE_COMPUTER_HANDOVER_EXPIRY_MINUTES: minutes,
  NIXIE_CAPTCHA_SOLVER: captchaSolver,
  NIXIE_CAPTCHA_SOLVER_KEY_PATH: text,
  NIXIE_VAULT_PENDING_NOTICE_AFTER: duration,
  NIXIE_VAULT_DUMPS_KEPT: pageCount,
  NIXIE_HOST_ADDRESSES: ranges,
  NIXIE_EGRESS_DENY: ranges,
  NIXIE_LOCAL_ORIGINS: localOrigins,
  NIXIE_PROPOSED_RULES_APPROVALS: count,
  NIXIE_PROPOSED_RULES_WINDOW_DAYS: days,
  NIXIE_PROPOSED_RULES_QUIET_DAYS: days,
  NIXIE_MANDATES_MAX_HOURS: hours,
  NIXIE_APPROVALS_DEFER_DEFAULT_MINUTES: laterMinutes,
  NIXIE_APPROVALS_DEFER_EVENING_AT: clockTime,
  NIXIE_APPROVALS_DEFER_MORNING_AT: clockTime,
  NIXIE_APPROVALS_LAPSE_DAYS_ACTION: days,
  NIXIE_APPROVALS_LAPSE_DAYS_SKILL: days,
  NIXIE_APPROVALS_LAPSE_DAYS_RULE_CHANGE: days,
  NIXIE_APPROVALS_LAPSE_DAYS_PROMPT: days,
});

// A setting that parse turns into its value, or into null when it can't. The message follows the
// setting's name in the refusal, which never repeats the value.
function buildSetting<T>(message: string, parse: (value: string) => T | null) {
  return z
    .string()
    .transform((value, ctx) => {
      const parsed = parse(value);

      if (parsed === null) {
        ctx.issues.push({ code: 'custom', input: value, message });

        return z.NEVER;
      }

      return parsed;
    })
    .optional();
}

// Number() reads spaces, hex and exponents too, so ' 80 ', 0x50 and 8e1 each read as 80.
function parseWholeNumber(value: string, min: number, max: number): number | null {
  const parsed = Number(value);

  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}
