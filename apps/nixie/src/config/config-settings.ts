import type { NixieEnvSettings } from '../types.ts';

type SettingShape = 'text' | 'number' | 'list';

export interface ConfigSetting {
  // What the settings file holds for it. A list is one the command reads split on commas.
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
  NIXIE_TELLS_FORGETS: {
    shape: 'text',
    about: 'Whether the model reads a line when you forget a message: yes or no. yes by default.',
  },
  NIXIE_LOG_LEVEL: { shape: 'text', about: 'debug, info, warn or error. info by default.' },
  NIXIE_PORT: { shape: 'number', about: 'The port that serves the API and the web client.' },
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
    shape: 'number',
    about: "The model's context window in tokens, for a model server of your own.",
  },
  NIXIE_MODEL_WITHIN: {
    shape: 'text',
    about: 'The one private network that the model may answer from, such as 192.168.1.20/32.',
  },
  NIXIE_MODEL_SEES_PICTURES: { shape: 'text', about: 'yes when the model reads images, or no.' },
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
} as const satisfies Readonly<
  Record<Exclude<keyof NixieEnvSettings, 'NIXIE_CONFIG_PATH'>, ConfigSetting>
>;
