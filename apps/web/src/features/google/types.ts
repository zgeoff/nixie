import type { OutputOf } from '@heynixie/contract';

export type GoogleSetup = OutputOf<'google.read-setup'>;

export type GoogleAccounts = OutputOf<'google.list-accounts'>;

export type GoogleAccount = GoogleAccounts['accounts'][number];

export type GoogleAnswer = GoogleAccounts['forgotten'][number]['googleAnswer'];
