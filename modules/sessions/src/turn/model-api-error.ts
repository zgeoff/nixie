import type { RecordInput } from '@heynixie/log/records';
import { StepFailedError } from '@heynixie/tasks/runner';
import type { ModelAPIErrorKind } from '@heynixie/wire/guest';
import { match } from 'ts-pattern';
import { modelAPIReasonPrefix } from './model-api-reason-prefix';

export class ModelAPIError extends StepFailedError {
  readonly kind: ModelAPIErrorKind;

  // The CLI's own text for the refused call, which never quotes the conversation, so a log may hold
  // it.
  readonly detail: string;

  constructor(
    kind: ModelAPIErrorKind,
    detail: string,
    providerName: string,
    records: readonly RecordInput[] = [],
  ) {
    super(`the conversation turn failed: the model API refused the call with ${kind}: ${detail}`, {
      reason: `${modelAPIReasonPrefix}${kind}`,
      isWaitingForOwner: isWaitingForOwner(kind),
      causeText: formatCause(kind, providerName),
      records,
    });

    this.name = 'ModelAPIError';
    this.kind = kind;
    this.detail = detail;
  }
}

// A retry of a quota, a billing or an account refusal, or a model the API lacks, fails the same way
// until the owner changes something outside nixie.
function isWaitingForOwner(kind: ModelAPIErrorKind): boolean {
  return match(kind)
    .with('quota', 'billing', 'account', 'model_not_found', () => true)
    .with('rate_limit', 'overloaded', 'server_error', 'unknown', () => false)
    .exhaustive();
}

// What the owner reads of the refusal, under the name of the provider that refused
function formatCause(kind: ModelAPIErrorKind, providerName: string): string {
  return match(kind)
    .with('quota', () => `${providerName} quota reached`)
    .with('rate_limit', () => `${providerName} rate limit reached`)
    .with('overloaded', () => `${providerName} is overloaded`)
    .with('server_error', () => `${providerName} server error`)
    .with('billing', () => `${providerName} billing problem`)
    .with('account', () => `${providerName} account needs attention`)
    .with('model_not_found', () => `${providerName} model not found`)
    .with('unknown', () => `${providerName} API error`)
    .exhaustive();
}
