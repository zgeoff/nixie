import type { OutputOf } from '@heynixie/contract';

export type Question = OutputOf<'kernel.questions'>[number];

export type AnswerResult = OutputOf<'kernel.answer'>;

export type ClosedState = Exclude<Question['state'], { kind: 'open' }>;

export type AnsweredResult = Extract<AnswerResult, { kind: 'answered' }>['result'];

export type QuestionField = Extract<
  Question['description'],
  { kind: 'drawn' }
>['value']['fields'][number];

export type FileField = Extract<QuestionField, { readonly file: unknown }>;
