// How the output of a start that runs begins.
export const RUNNING_PREFIX = 'running ';

// The operations a signed-in device must list, one from each feature the image serves.
export const SERVED_OPERATIONS = ['devices.list', 'rules.list', 'kernel.activity'] as const;
