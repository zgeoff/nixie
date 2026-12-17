import type { OutputOf } from '@heynixie/contract';

export type Question = OutputOf<'kernel.questions'>[number];

export type AnswerResult = OutputOf<'kernel.answer'>;

export type AnsweredResult = Extract<AnswerResult, { kind: 'answered' }>['result'];
