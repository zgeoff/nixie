import { WATCHED_EVENTS } from '@heynixie/coding';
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
import { parseHomeModels } from './parse-home-models.ts';
import { parseHTTPSOrigin } from './parse-https-origin.ts';
import { parseOrigin } from './parse-origin.ts';
import { parseToolOverrides } from './parse-tool-overrides.ts';
import { parseWakes } from './parse-wakes.ts';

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

const httpsOrigin = buildSetting(
  'must be an https address with no path, such as https://api.twilio.com',
  parseHTTPSOrigin,
);

const contextWindow = buildSetting(
  "must be the model's context window in tokens, such as 200000",
  (value) => parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

const maxNotes = buildSetting('must be how many notes the notebook holds, such as 250', (value) =>
  parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

const noteChars = buildSetting(
  'must be the most characters one note holds, such as 50000',
  (value) => parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

const minutes = buildSetting('must be a whole number of minutes, 1 or more', (value) =>
  parseWholeNumber(value, 1, MAX_MINUTES),
);

const seconds = buildSetting('must be a whole number of seconds, 1 or more', (value) =>
  parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

const characters = buildSetting('must be a whole number of characters, 1 or more', (value) =>
  parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

// Its message says which part of the mapping is wrong.
const toolOverrides = z
  .string()
  .transform((value, ctx) => {
    const parsed = parseToolOverrides(value);

    if (parsed.kind === 'invalid') {
      ctx.issues.push({ code: 'custom', input: value, message: parsed.message });

      return z.NEVER;
    }

    return parsed.overrides;
  })
  .optional();

const yesOrNo = buildSetting('must be yes or no', (value) =>
  value === 'yes' || value === 'no' ? value : null,
);

const milliseconds = buildSetting('must be a whole number of milliseconds above 0', (value) =>
  parseWholeNumber(value, 1, 600_000),
);

const wakes = buildSetting(
  `must hold any of ${WATCHED_EVENTS.join(', ')}, split on commas or spaces, or be none`,
  parseWakes,
);

const share = buildSetting('must be a share above 0 and up to 1, such as 0.8', (value) =>
  parseDecimal(value, (parsed) => parsed > 0 && parsed <= 1),
);

const summaryTokens = buildSetting('must be a whole number of tokens from 100 up', (value) =>
  parseWholeNumber(value, 100, Number.MAX_SAFE_INTEGER),
);

const tokens = buildSetting('must be a whole number of tokens, or 0', (value) =>
  parseWholeNumber(value, 0, Number.MAX_SAFE_INTEGER),
);

const count = buildSetting('must be a whole number above 0', (value) =>
  parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

const warnDays = buildSetting('must be a number of days, or 0', (value) =>
  parseDecimal(value, (parsed) => parsed >= 0 && parsed <= Number.MAX_SAFE_INTEGER),
);

const alwaysOrOff = buildSetting('must be always or off', (value) =>
  value === 'always' || value === 'off' ? value : null,
);

const copiesDays = buildSetting('must be 3, 7 or 30', (value) =>
  value === '3' || value === '7' || value === '30' ? Number(value) : null,
);

const bytes = buildSetting('must be a whole number of bytes above 0', (value) =>
  parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

const homeModels = z
  .string()
  .transform((value, ctx) => {
    const parsed = parseHomeModels(value);

    if (parsed.kind === 'invalid') {
      ctx.issues.push({ code: 'custom', input: value, message: parsed.issue });

      return z.NEVER;
    }

    return parsed.models;
  })
  .optional();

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

const wholeAboveZero = buildSetting('must be a whole number above 0, such as 200', (value) =>
  parseWholeNumber(value, 1, Number.MAX_SAFE_INTEGER),
);

// A smaller index has no room for its own headings.
const LEAST_INDEX_TOKENS = 3000;

const indexTokens = buildSetting(
  `must be ${LEAST_INDEX_TOKENS} or more, or 0 to leave the memory index out`,
  (value) =>
    value === '0' ? 0 : parseWholeNumber(value, LEAST_INDEX_TOKENS, Number.MAX_SAFE_INTEGER),
);

const triggerItems = buildSetting('must be a whole number from 0 to 20', (value) =>
  parseWholeNumber(value, 0, 20),
);

const minScore = buildSetting('must be a number that is 0 or more, such as 6.4', (value) =>
  parseDecimal(value, (parsed) => parsed >= 0 && parsed <= Number.MAX_SAFE_INTEGER),
);

const minSimilarity = buildSetting('must be a number from -1 to 1, such as 0.57', (value) =>
  parseDecimal(value, (parsed) => parsed >= -1 && parsed <= 1),
);

const countOrZero = buildSetting('must be a whole number, 0 or more', (value) =>
  parseWholeNumber(value, 0, Number.MAX_SAFE_INTEGER),
);

const typedURLCovers = buildSetting('must be redirects or named_url', (value) =>
  value === 'redirects' || value === 'named_url' ? value : null,
);

const searchURL = buildSetting(
  'must be the https address of the search service, such as https://kagi.com/api/v1',
  (value) => (URL.parse(value)?.protocol === 'https:' ? value : null),
);

// The token of the mailbox goes with each request, so no other origin may take one.
const mailSessionURL = buildSetting(
  'must be an address at https://api.fastmail.com, because nixie sends the token of your mailbox there',
  (value) => (URL.parse(value)?.origin === 'https://api.fastmail.com' ? value : null),
);

const registry = buildSetting(
  'must be the https address of an npm registry, such as https://registry.npmjs.org',
  parseRegistry,
);

const displayCurrency = buildSetting(
  'must be the code of a currency other than US dollars, such as EUR. nixie shows dollars without it',
  (value) => (/^[A-Z]{3}$/u.test(value) && value !== 'USD' ? value : null),
);

const ratesURL = buildSetting(
  'must be the http or https address of the exchange rates, such as https://api.frankfurter.dev/v1',
  (value) => (z.url({ protocol: /^https?$/u }).safeParse(value).success ? value : null),
);

const conversionMargin = buildSetting('must be a share from 0 to 1, such as 0.03', (value) =>
  parseDecimal(value, (parsed) => parsed >= 0 && parsed <= 1),
);

const upToThousand = buildSetting('must be a whole number from 1 to 1000', (value) =>
  parseWholeNumber(value, 1, 1000),
);

const wholeDays = buildSetting('must be a whole number of days from 1 to 36500', (value) =>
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
  NIXIE_CONFIG_PATH: text,
  NIXIE_DATA_PATH: text,
  NIXIE_ROOT_KEY_PATH: text,
  NIXIE_OWNER_ZONE: zone.default('UTC'),
  NIXIE_OWNER_NAME: text,
  NIXIE_WAKE_AFTER: duration,
  NIXIE_TASKS_RUNNERS: upToThousand,
  NIXIE_OUTAGE_NOTICE_MINUTES: minutes,
  NIXIE_PASSKEY_WINDOW_MINUTES: minutes,
  NIXIE_NOTEBOOK_MAX_NOTES: maxNotes,
  NIXIE_NOTEBOOK_NOTE_CHARS: noteChars,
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
  NIXIE_REQUEST_COPIES: alwaysOrOff,
  NIXIE_REQUEST_COPIES_DAYS: copiesDays,
  NIXIE_REQUEST_COPIES_BYTES: bytes,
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
  NIXIE_HOME_MODELS: homeModels,
  NIXIE_KEY_WARN_DAYS: warnDays,
  NIXIE_COMPACTION_THRESHOLD: share,
  NIXIE_COMPACTION_FAILURE_LIMIT: count,
  NIXIE_COMPACTION_HEADS_UP: share,
  NIXIE_COMPACTION_SUMMARY_TOKENS: summaryTokens,
  NIXIE_COMPACTION_RECENT_TOKENS: tokens,
  NIXIE_MODEL_CALLS_PER_TURN: count,
  NIXIE_UNANSWERED_REQUESTS: count,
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
  NIXIE_RENDER_IMAGE: text,
  NIXIE_HOST_ADDRESSES: ranges,
  NIXIE_EGRESS_DENY: ranges,
  NIXIE_LOCAL_ORIGINS: localOrigins,
  NIXIE_TEXTS_POLL_INTERVAL: duration,
  NIXIE_TEXTS_PROVIDER_URL: httpsOrigin,
  NIXIE_MEMORY_PINNED_CORE_TOKENS: wholeAboveZero,
  NIXIE_MEMORY_INDEX_TOKENS: indexTokens,
  NIXIE_MEMORY_INDEX_OPEN_TOPIC_ITEMS: wholeAboveZero,
  NIXIE_MEMORY_INDEX_TOPIC_PAGE: wholeAboveZero,
  NIXIE_MEMORY_TRIGGER_ITEMS: triggerItems,
  NIXIE_MEMORY_TRIGGER_MIN_SCORE: minScore,
  NIXIE_MEMORY_TRIGGER_MIN_SIMILARITY: minSimilarity,
  NIXIE_WEB_FETCH_BODY_BYTES: count,
  NIXIE_WEB_FETCH_IMAGE_BYTES: count,
  NIXIE_WEB_FETCH_IMAGE_LONG_EDGE: count,
  NIXIE_WEB_FETCH_TIMEOUT_MS: count,
  NIXIE_WEB_FETCH_REDIRECTS: countOrZero,
  NIXIE_WEB_FETCH_TEXT_BYTES: count,
  NIXIE_WEB_FETCH_LINK_PATH_CHARS: count,
  NIXIE_WEB_FETCH_PAGE_STORE_BYTES: count,
  NIXIE_WEB_FETCH_CACHE_MS: countOrZero,
  NIXIE_WEB_FETCH_BACKOFF_MS: countOrZero,
  NIXIE_WEB_FETCH_BACKOFF_CAP_MS: countOrZero,
  NIXIE_WEB_FETCH_BACKOFF_WAIT_MS: countOrZero,
  NIXIE_WEB_FETCH_SECRET_TYPED_URL_COVERS: typedURLCovers,
  NIXIE_SEARCH_PRICE_MICROS: count,
  NIXIE_SEARCH_API_URL: searchURL,
  NIXIE_MAIL_HOST_POLL_INTERVAL: duration,
  NIXIE_MAIL_SESSION_URL: mailSessionURL,
  NIXIE_GOOGLE_GMAIL_POLL_INTERVAL: duration,
  NIXIE_GOOGLE_BREAK_NOTICE: duration,
  NIXIE_WAKE_RULES_WINDOW: duration,
  NIXIE_WAKE_RULES_REPLY_EXPIRY: duration,
  NIXIE_PROPOSED_RULES_APPROVALS: upToThousand,
  NIXIE_PROPOSED_RULES_WINDOW_DAYS: wholeDays,
  NIXIE_PROPOSED_RULES_QUIET_DAYS: wholeDays,
  NIXIE_MANDATES_MAX_HOURS: hours,
  NIXIE_APPROVALS_DEFER_DEFAULT_MINUTES: laterMinutes,
  NIXIE_APPROVALS_DEFER_EVENING_AT: clockTime,
  NIXIE_APPROVALS_DEFER_MORNING_AT: clockTime,
  NIXIE_APPROVALS_LAPSE_DAYS_ACTION: wholeDays,
  NIXIE_APPROVALS_LAPSE_DAYS_SKILL: wholeDays,
  NIXIE_APPROVALS_LAPSE_DAYS_RULE_CHANGE: wholeDays,
  NIXIE_APPROVALS_LAPSE_DAYS_PROMPT: wholeDays,
  NIXIE_REMINDERS_MIN_GAP_MINUTES: minutes,
  NIXIE_MCP_LISTING_TIMEOUT_SECONDS: seconds,
  NIXIE_MCP_RESULT_TEXT_CHARS: characters,
  NIXIE_MCP_TOOL_OVERRIDES: toolOverrides,
  NIXIE_CODING_TOOL_WAIT_MS: milliseconds,
  NIXIE_CODING_WAKE_STARTED: wakes,
  NIXIE_CODING_WAKE_JOINED: wakes,
  NIXIE_NOTICE_PRESENCE_SECONDS: seconds,
  NIXIE_NOTICE_BATCH_SECONDS: seconds,
  NIXIE_SCREENS_PACKAGE_REGISTRY: registry,
  NIXIE_PROJECTS_PROJECT_BYTES: bytes,
  NIXIE_PROJECTS_TOTAL_BYTES: bytes,
  NIXIE_DISPLAY_CURRENCY: displayCurrency,
  NIXIE_RATES_URL: ratesURL,
  NIXIE_WALLET_CONVERSION_MARGIN: conversionMargin,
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

// Digits with at most one point, because Number() reads hex and exponents too.
function parseDecimal(value: string, isInRange: (parsed: number) => boolean): number | null {
  const parsed = /^-?\d+(?:\.\d+)?$/u.test(value) ? Number(value) : Number.NaN;

  return isInRange(parsed) ? parsed : null;
}

// A registry may live below a path. One with a sign-in, a query or a fragment is refused, because nixie
// shows the address on a card.
function parseRegistry(value: string): string | null {
  const url = URL.canParse(value) ? new URL(value) : null;

  return url !== null &&
    url.protocol === 'https:' &&
    url.href === `${url.origin}${url.pathname}` &&
    !/[?#]/u.test(value)
    ? url.href.replace(/\/+$/u, '')
    : null;
}
