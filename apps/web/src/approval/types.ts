import type { ApprovalRead } from '../types';
import type { DeferSettings } from './build-defer-times';

export interface ThreadApprovals {
  readonly reads: ReadonlyMap<string, ApprovalRead>;
  readonly defer: DeferSettings;
  readonly refresh: () => void;
}

// The subject and the text of a mail card while the user edits them
export interface MailDraft {
  readonly subject: string;
  readonly text: string;
}

// The parts of a mail that the user changed, as the answer sends them
export interface MailEdit {
  readonly subject?: string;
  readonly text?: string;
}
