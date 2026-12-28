import type { NixieEnvSettings } from '../types.ts';

type SettingShape = 'text' | 'integer' | 'number' | 'list' | 'mapping' | 'mappings';

export interface ConfigSetting {
  // What the settings file holds for it. The variable holds a list split on commas, and one mapping or
  // a list of them as JSON.
  readonly shape: SettingShape;

  // What an editor shows beside the key.
  readonly about: string;
}

// Every setting but the one that names the file, by the name of its variable.
export const CONFIG_SETTINGS = {
  NIXIE_DATA_PATH: { shape: 'text', about: 'The file that holds the store.' },
  NIXIE_ROOT_KEY_PATH: { shape: 'text', about: 'The file that holds the root key.' },
  NIXIE_OWNER_ZONE: {
    shape: 'text',
    about:
      'The time zone nixie reads times in until a message of yours brings another, such as Europe/Lisbon. UTC by default.',
  },
  NIXIE_OWNER_NAME: { shape: 'text', about: 'The name the model calls you.' },
  NIXIE_WAKE_AFTER: {
    shape: 'text',
    about: 'How long the conversation is idle before nixie wakes it, such as 15m.',
  },
  NIXIE_LOG_LEVEL: { shape: 'text', about: 'debug, info, warn or error. info by default.' },
  NIXIE_PORT: { shape: 'integer', about: 'The port that serves the API and the web client.' },
  NIXIE_LISTEN: {
    shape: 'text',
    about: 'The IP address to listen on. This machine alone by default.',
  },
  NIXIE_ORIGIN: {
    shape: 'text',
    about: 'The address your browser opens: https, or http on localhost, with no path.',
  },
  NIXIE_READER_TOKENS: {
    shape: 'text',
    about: 'The file that holds the tokens whose sessions can only read.',
  },
  NIXIE_WEB_DIR: { shape: 'text', about: 'The folder that holds the web client.' },
  NIXIE_ENCODER_DIR: { shape: 'text', about: 'The folder that holds the search model.' },
  NIXIE_FILES_DIR: { shape: 'text', about: 'The folder that nixie keeps files in.' },
  NIXIE_BACKUP_DIR: {
    shape: 'text',
    about: 'The folder that nixie shares with the backup job.',
  },
  NIXIE_BACKUP_EVERY: {
    shape: 'text',
    about: 'How often nixie backs itself up, such as 30m, or off. 1h by default.',
  },
  NIXIE_REQUEST_COPIES: {
    shape: 'text',
    about: 'always to keep a copy of each request to the model, or off. off by default.',
  },
  NIXIE_REQUEST_COPIES_DAYS: {
    shape: 'integer',
    about: 'How many days nixie keeps each copy: 3, 7 or 30. 7 by default.',
  },
  NIXIE_REQUEST_COPIES_BYTES: {
    shape: 'integer',
    about: 'How many bytes the copies may take. 2147483648 by default.',
  },
  NIXIE_REQUEST_COPIES_DIR: {
    shape: 'text',
    about: 'The folder that keeps a copy of each request to the model.',
  },
  NIXIE_MODEL_API: { shape: 'text', about: 'The API that the first model speaks.' },
  NIXIE_MODEL: { shape: 'text', about: 'The name of the first model.' },
  NIXIE_MODEL_BASE_URL: { shape: 'text', about: "The address of the model's API." },
  NIXIE_MODEL_EFFORT: { shape: 'text', about: 'How hard the model thinks.' },
  NIXIE_MODEL_CREDENTIAL: { shape: 'text', about: 'The kind of credential the key file holds.' },
  NIXIE_MODEL_KEY_PATH: { shape: 'text', about: "The file that holds the model's key." },
  NIXIE_MODEL_CONTEXT_WINDOW: {
    shape: 'integer',
    about: "The model's context window in tokens, for a model server of your own.",
  },
  NIXIE_MODEL_WITHIN: {
    shape: 'text',
    about: 'The one private network that the model may answer from, such as 192.168.1.20/32.',
  },
  NIXIE_MODEL_SEES_PICTURES: { shape: 'text', about: 'yes when the model reads images, or no.' },
  NIXIE_HOME_MODELS: {
    shape: 'mappings',
    about: 'The model servers of your own, each with an id, a base_url and a model.',
  },
  NIXIE_KEY_WARN_DAYS: {
    shape: 'number',
    about: "How many days before a model's credential ends nixie warns you. 3 by default.",
  },
  NIXIE_COMPACTION_FAILURE_LIMIT: {
    shape: 'integer',
    about: 'How many consecutive summary failures trigger a rebuild. 3 by default.',
  },
  NIXIE_COMPACTION_THRESHOLD: {
    shape: 'number',
    about: 'The share of the context window at which nixie compacts a thread. 0.8 by default.',
  },
  NIXIE_COMPACTION_HEADS_UP: {
    shape: 'number',
    about: 'The share at which nixie tells the model that a compaction is near. 0.7 by default.',
  },
  NIXIE_COMPACTION_SUMMARY_TOKENS: {
    shape: 'integer',
    about: 'How many tokens the summary of a compaction may take. 2000 by default.',
  },
  NIXIE_COMPACTION_RECENT_TOKENS: {
    shape: 'integer',
    about: 'How many tokens of the newest messages a compaction keeps whole. 20000 by default.',
  },
  NIXIE_MODEL_CALLS_PER_TURN: {
    shape: 'integer',
    about: 'How many requests one turn may send to the model. 100 by default.',
  },
  NIXIE_UNANSWERED_REQUESTS: {
    shape: 'integer',
    about: 'How many requests in a row may go unanswered before a turn waits. 3 by default.',
  },
  NIXIE_IMPD_URL: {
    shape: 'text',
    about: 'The address of the sandbox host. With none, nixie runs with no model.',
  },
  NIXIE_IMPD_TOKEN_PATH: {
    shape: 'text',
    about: "The file that holds the sandbox host's token.",
  },
  NIXIE_MODEL_IMAGE: {
    shape: 'text',
    about: "The image that the model's guest runs in. The release sets it.",
  },
  NIXIE_CODE_IMAGE: {
    shape: 'text',
    about: "The image that the model's code runs in. The release sets it.",
  },
  NIXIE_COMPUTER_IMAGE: {
    shape: 'text',
    about: "The image that the assistant's computer runs in. The release sets it.",
  },
  NIXIE_COMPUTER_LOCALE: {
    shape: 'text',
    about:
      "The language that sites see on the assistant's computer, such as en-AU. The browser's own by default.",
  },
  NIXIE_COMPUTER_IDLE_HAND_BACK_MINUTES: {
    shape: 'integer',
    about:
      'How many minutes without input from you before the computer goes back to the assistant. 30 by default.',
  },
  NIXIE_COMPUTER_HANDOVER_EXPIRY_MINUTES: {
    shape: 'integer',
    about:
      'How many minutes the assistant waits for you to take over the computer before its ask lapses. 60 by default.',
  },
  NIXIE_CAPTCHA_SOLVER: {
    shape: 'text',
    about:
      'The service that solves the challenges of a page: capsolver. With none, the assistant asks you to take over.',
  },
  NIXIE_CAPTCHA_SOLVER_KEY_PATH: {
    shape: 'text',
    about: "The file that holds the captcha solver's key.",
  },
  NIXIE_VAULT_PENDING_NOTICE_AFTER: {
    shape: 'text',
    about:
      'How long a sign-up stays unfinished before nixie tells you, such as 48h. 7d by default.',
  },
  NIXIE_VAULT_DUMPS_KEPT: {
    shape: 'integer',
    about: 'How many pages nixie keeps of the sign-ins and other fills that failed. 50 by default.',
  },
  NIXIE_RENDER_IMAGE: {
    shape: 'text',
    about: 'The image that draws previews of your screens. The release sets it.',
  },
  NIXIE_SCREENS_PACKAGE_REGISTRY: {
    shape: 'text',
    about:
      'The npm registry that the packages of widgets come from. https://registry.npmjs.org by default.',
  },
  NIXIE_PROJECTS_PROJECT_BYTES: {
    shape: 'integer',
    about:
      'The most bytes that the files of one widget may take over all its versions. 268435456 by default.',
  },
  NIXIE_PROJECTS_TOTAL_BYTES: {
    shape: 'integer',
    about: 'The most bytes that the files of every widget may take. 4294967296 by default.',
  },
  NIXIE_HOST_ADDRESSES: {
    shape: 'list',
    about: "The host's own addresses, which nixie calls only for an origin in local_origins.",
  },
  NIXIE_EGRESS_DENY: {
    shape: 'list',
    about: 'More addresses or networks that nixie never calls.',
  },
  NIXIE_LOCAL_ORIGINS: {
    shape: 'list',
    about:
      'The origins of servers on the host that nixie may call, such as http://localhost:11434.',
  },
  NIXIE_TEXTS_POLL_INTERVAL: {
    shape: 'text',
    about: 'How often nixie asks the phone provider for new texts, such as 1m. 20s by default.',
  },
  NIXIE_TEXTS_PROVIDER_URL: {
    shape: 'text',
    about: 'The https address of the phone provider. https://api.twilio.com by default.',
  },
  NIXIE_MEMORY_PINNED_CORE_TOKENS: {
    shape: 'integer',
    about: 'The most tokens that the pinned facts take. 2000 by default.',
  },
  NIXIE_MEMORY_INDEX_TOKENS: {
    shape: 'integer',
    about:
      'The most tokens that the memory index takes: 3000 or more, or 0 to leave it out. 3000 by default.',
  },
  NIXIE_MEMORY_INDEX_OPEN_TOPIC_ITEMS: {
    shape: 'integer',
    about: 'How many facts a topic may hold before it opens folded. 25 by default.',
  },
  NIXIE_MEMORY_INDEX_TOPIC_PAGE: {
    shape: 'integer',
    about: 'How many gists one page of a topic holds. 200 by default.',
  },
  NIXIE_MEMORY_TRIGGER_ITEMS: {
    shape: 'integer',
    about: "The most facts that a turn's text brings up, 20 at most. 3 by default.",
  },
  NIXIE_MEMORY_TRIGGER_MIN_SCORE: {
    shape: 'number',
    about: "The least score by words of a fact that a turn's text brings up. 6.4 by default.",
  },
  NIXIE_MEMORY_TRIGGER_MIN_SIMILARITY: {
    shape: 'number',
    about:
      "The least likeness by meaning of a fact that a turn's text brings up, from -1 to 1. 0.57 by default.",
  },
  NIXIE_WEB_FETCH_BODY_BYTES: {
    shape: 'integer',
    about: 'The most bytes that nixie reads of a page. 2097152 by default.',
  },
  NIXIE_WEB_FETCH_IMAGE_BYTES: {
    shape: 'integer',
    about: 'The most bytes of a picture that nixie fetches. 5242880 by default.',
  },
  NIXIE_WEB_FETCH_IMAGE_LONG_EDGE: {
    shape: 'integer',
    about:
      'The most pixels on the long edge of a fetched picture. nixie makes a larger one smaller. 1568 by default.',
  },
  NIXIE_WEB_FETCH_TIMEOUT_MS: {
    shape: 'integer',
    about: 'How many milliseconds nixie waits for a page. 15000 by default.',
  },
  NIXIE_WEB_FETCH_REDIRECTS: {
    shape: 'integer',
    about: 'How many redirects one fetch follows. 5 by default.',
  },
  NIXIE_WEB_FETCH_TEXT_BYTES: {
    shape: 'integer',
    about: 'How many bytes of text one part of a page holds. 20000 by default.',
  },
  NIXIE_WEB_FETCH_LINK_PATH_CHARS: {
    shape: 'integer',
    about: "How many characters of a link's path its tag shows. 24 by default.",
  },
  NIXIE_WEB_FETCH_PAGE_STORE_BYTES: {
    shape: 'integer',
    about: 'How many bytes of pages nixie keeps for one transcript. 20971520 by default.',
  },
  NIXIE_WEB_FETCH_CACHE_MS: {
    shape: 'integer',
    about:
      'How many milliseconds a stored page answers a new fetch, or 0 for never. 300000 by default.',
  },
  NIXIE_WEB_FETCH_BACKOFF_MS: {
    shape: 'integer',
    about:
      'How many milliseconds nixie pauses for a site that asks for a pause and names no time. 30000 by default.',
  },
  NIXIE_WEB_FETCH_BACKOFF_CAP_MS: {
    shape: 'integer',
    about: 'The most milliseconds that nixie pauses for a site. 300000 by default.',
  },
  NIXIE_WEB_FETCH_BACKOFF_WAIT_MS: {
    shape: 'integer',
    about: 'How many milliseconds a fetch waits for a pause to end. 5000 by default.',
  },
  NIXIE_WEB_FETCH_SECRET_TYPED_URL_COVERS: {
    shape: 'text',
    about:
      'What an address that you typed with a secret in it allows: redirects for its redirects too, or named_url for that address alone. redirects by default.',
  },
  NIXIE_SEARCH_PRICE_MICROS: {
    shape: 'integer',
    about: 'What one web search costs, in millionths of a dollar. 12000 by default.',
  },
  NIXIE_SEARCH_API_URL: {
    shape: 'text',
    about: 'The https address of the search service. https://kagi.com/api/v1 by default.',
  },
  NIXIE_MAIL_HOST_POLL_INTERVAL: {
    shape: 'text',
    about: 'How often nixie asks the mail service for new mail, such as 1m. 30s by default.',
  },
  NIXIE_MAIL_SESSION_URL: {
    shape: 'text',
    about: "The https address where the mail service starts. Fastmail's by default.",
  },
  NIXIE_GOOGLE_GMAIL_POLL_INTERVAL: {
    shape: 'text',
    about: 'How often nixie looks for new mail in each Google account, such as 5m. 2m by default.',
  },
  NIXIE_GOOGLE_BREAK_NOTICE: {
    shape: 'text',
    about:
      'How long a Google account stays broken before nixie tells you once more, such as 36h. 2d by default.',
  },
  NIXIE_WAKE_RULES_WINDOW: {
    shape: 'text',
    about:
      'How long the news that follows a first wake gathers before it wakes the assistant again, such as 5m. 15m by default.',
  },
  NIXIE_WAKE_RULES_REPLY_EXPIRY: {
    shape: 'text',
    about: 'How long nixie waits for an answer to a message it sent, such as 24h. 7d by default.',
  },
  NIXIE_PROPOSED_RULES_APPROVALS: {
    shape: 'integer',
    about: 'How many alike approvals make nixie propose a rule. 3 by default.',
  },
  NIXIE_PROPOSED_RULES_WINDOW_DAYS: {
    shape: 'integer',
    about: 'How many days those approvals may span. 30 by default.',
  },
  NIXIE_PROPOSED_RULES_QUIET_DAYS: {
    shape: 'integer',
    about: 'How many days nixie waits before it proposes a refused rule again. 30 by default.',
  },
  NIXIE_MANDATES_MAX_HOURS: {
    shape: 'integer',
    about: 'How many hours a mandate may last at most.',
  },
  NIXIE_APPROVALS_DEFER_DEFAULT_MINUTES: {
    shape: 'integer',
    about: 'How many minutes a card waits when you put it off.',
  },
  NIXIE_APPROVALS_DEFER_EVENING_AT: {
    shape: 'text',
    about: 'When a card that you put off to the evening comes back, such as 18:00.',
  },
  NIXIE_APPROVALS_DEFER_MORNING_AT: {
    shape: 'text',
    about: 'When a card that you put off to the morning comes back, such as 08:00.',
  },
  NIXIE_APPROVALS_LAPSE_DAYS_ACTION: {
    shape: 'integer',
    about: 'How many days a card for an action waits for you before it lapses.',
  },
  NIXIE_APPROVALS_LAPSE_DAYS_SKILL: {
    shape: 'integer',
    about: 'How many days a card for a skill waits for you before it lapses.',
  },
  NIXIE_APPROVALS_LAPSE_DAYS_RULE_CHANGE: {
    shape: 'integer',
    about: 'How many days a card for a change of a rule waits for you before it lapses.',
  },
  NIXIE_APPROVALS_LAPSE_DAYS_PROMPT: {
    shape: 'integer',
    about: 'How many days a card for a change of the prompt waits for you before it lapses.',
  },
  NIXIE_TASKS_RUNNERS: {
    shape: 'integer',
    about: 'How many tasks work at once, up to 1000. 3 by default.',
  },
  NIXIE_OUTAGE_NOTICE_MINUTES: {
    shape: 'integer',
    about:
      'How many minutes nixie must have been off before it tells the assistant, when something came due meanwhile. 10 by default.',
  },
  NIXIE_PASSKEY_WINDOW_MINUTES: {
    shape: 'integer',
    about: 'How many minutes one passkey tap counts for. 10 by default.',
  },
  NIXIE_CODING_TOOL_WAIT_MS: {
    shape: 'integer',
    about:
      'How many milliseconds a steer or a message to a coding session waits for its outcome. 5000 by default.',
  },
  NIXIE_CODING_WAKE_STARTED: {
    shape: 'list',
    about:
      'What wakes the assistant from a coding session that it started: waiting, idle, blocked, decision, ended or gone. All of them by default, and none on its own turns them off.',
  },
  NIXIE_CODING_WAKE_JOINED: {
    shape: 'list',
    about:
      'What wakes the assistant from a coding session that it joined, in the same words. waiting, ended and gone by default.',
  },
  NIXIE_NOTEBOOK_MAX_NOTES: {
    shape: 'integer',
    about: 'How many notes the notebook holds. 250 by default.',
  },
  NIXIE_NOTEBOOK_NOTE_CHARS: {
    shape: 'integer',
    about: 'The most characters that one note holds. 50000 by default.',
  },
  NIXIE_DISPLAY_CURRENCY: {
    shape: 'text',
    about: 'The code of a second currency that nixie shows amounts in, such as EUR.',
  },
  NIXIE_RATES_URL: {
    shape: 'text',
    about:
      'The address that the exchange rates come from. https://api.frankfurter.dev/v1 by default.',
  },
  NIXIE_WALLET_CONVERSION_MARGIN: {
    shape: 'number',
    about:
      "The share that nixie adds to the exchange rate for the bank's fee on a payment, from 0 to 1. 0.03 by default.",
  },
  NIXIE_REMINDERS_MIN_GAP_MINUTES: {
    shape: 'integer',
    about: 'The fewest minutes between two reminders of one series. 15 by default.',
  },
  NIXIE_MCP_LISTING_TIMEOUT_SECONDS: {
    shape: 'integer',
    about: 'How many seconds a tool server may take to list its tools. 10 by default.',
  },
  NIXIE_MCP_RESULT_TEXT_CHARS: {
    shape: 'integer',
    about:
      "The most characters nixie keeps of the text a server's tool answers. 100000 by default.",
  },
  NIXIE_MCP_TOOL_OVERRIDES: {
    shape: 'mapping',
    about:
      'What you correct of the tools of your servers, by the name of each, such as garden.water.',
  },
  NIXIE_NOTICE_PRESENCE_SECONDS: {
    shape: 'integer',
    about: 'How many seconds after a page was last on screen an alert waits. 120 by default.',
  },
  NIXIE_NOTICE_BATCH_SECONDS: {
    shape: 'integer',
    about: 'How many seconds nixie waits for more before it tells your browsers. 30 by default.',
  },
} as const satisfies Readonly<
  Record<Exclude<keyof NixieEnvSettings, 'NIXIE_CONFIG_PATH'>, ConfigSetting>
>;
