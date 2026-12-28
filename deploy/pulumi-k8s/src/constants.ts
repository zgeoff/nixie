export const NIXIE_PORT = 8080;
export const NIXIE_LABELS = { app: 'nixie' };

// nixie's user, in its image
export const NIXIE_USER_ID = 10_001;
export const DATA_PATH = '/data';

// inside the data volume: where nixie keeps its files, and a place for the backups you make
export const FILES_FOLDER = 'files';
export const BACKUP_FOLDER = 'backup';
export const SECRETS_PATH = '/run/secrets';

// the file in that folder where the image looks for the root key
export const ROOT_KEY_FILE = 'nixie-root-key';
export const CONFIG_FOLDER = '/etc/nixie';
export const CONFIG_FILE = 'config.yaml';
