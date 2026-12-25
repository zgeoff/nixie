import type { InputOf, OutputOf } from '@heynixie/contract';

export type ListedMail = OutputOf<'mail.list'>['mails'][number];

export type Mailbox = NonNullable<OutputOf<'mail.read-mailbox'>>;

export type MailBox = NonNullable<InputOf<'mail.list'>['box']>;
