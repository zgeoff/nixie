import type { Impact } from '@heynixie/kernel';

export const TEXT_SUBJECT_TYPE = 'texts.text';
export const NUMBER_SUBJECT_TYPE = 'texts.number';
export const SEND_SUBJECT_TYPE = 'texts.send';
export const TEXT_KINDS = { arrived: 'texts.arrived', sent: 'texts.sent' } as const;

export const NUMBER_KINDS = {
  connected: 'texts.connected',
  disconnected: 'texts.disconnected',
  polled: 'texts.polled',
} as const;

export const SEND_KINDS = { began: 'texts.send-began', ended: 'texts.send-ended' } as const;

export const READS_TEXTS: Impact = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
};
