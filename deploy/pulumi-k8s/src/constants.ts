export const NIXIE_PORT = 8080;
export const NIXIE_LABELS = { app: 'nixie' };

// nixie's user, in both images
export const NIXIE_USER_ID = 10_001;
export const DATA_PATH = '/data';

// where nixie keeps its files and puts its backups, inside the data volume
export const FILES_FOLDER = 'files';
export const BACKUP_FOLDER = 'backup';
export const SECRETS_PATH = '/run/secrets';

// the file in that folder where the image looks for the root key
export const ROOT_KEY_FILE = 'nixie-root-key';
export const CONFIG_FOLDER = '/etc/nixie';
export const CONFIG_FILE = 'config.yaml';
