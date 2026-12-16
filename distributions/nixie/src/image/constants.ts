// The words the served check posts through the API, then through the browser.
export const SERVED_TEXTS = [
  'image check: posted through the API',
  'image check: posted in the browser',
] as const;

// What a start with no rules folder prints first, as a fresh deployment's start does.
export const NO_RULES_WARNING =
  'warning: no rules are in force, so every tool call of the assistant waits for your approval; set NIXIE_RULES_DIR to a folder of rules files';

// How the output of a start that runs begins.
export const RUNNING_PREFIX = `${NO_RULES_WARNING}\nrunning `;
