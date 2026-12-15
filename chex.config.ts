import { defineChex } from '@zgeoff/chex/config';

// `chex name-leaks` keeps feature names out of core, so core never grows a registry of features
export default defineChex({
  nameLeaks: {
    folders: ['packages/core/src'],
    names: ['notebook', 'reminders', 'voice', 'mail', 'ledger', 'vault', 'browser', 'purchasing'],
    skip: [],
    plainWords: ['mail', 'voice', 'browser'],
    ignoredIdentifiers: [],
    exceptions: {},
    owned: {},
  },
});
