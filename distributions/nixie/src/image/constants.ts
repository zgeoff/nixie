import { NO_RULES_WARNING } from '../rules/constants.ts';

// The words the served check posts through the API, then through the browser.
export const SERVED_TEXTS = [
  'image check: posted through the API',
  'image check: posted in the browser',
] as const;

// How the output of a start that runs begins, after the no-rules warning a fresh deployment prints.
export const RUNNING_PREFIX = `${NO_RULES_WARNING}\nrunning `;
