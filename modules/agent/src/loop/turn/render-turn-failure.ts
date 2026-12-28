import { match } from 'ts-pattern';
import type { PictureLimit } from '../../types.ts';
import { renderPictureLimit } from '../render/render-picture-limit.ts';
import type { FailureReason } from './pick-step.ts';

export interface TurnFailureFacts {
  // Says that a memory kill ended the turn's last request, or is null when none did.
  readonly outOfMemory: string | null;

  // Whether the reader can retry by writing to the thread again, which the text then says.
  readonly canWriteAgain: boolean;

  // How many pictures the turn's last request held and what the model takes, or null when it held none.
  readonly pictures: { readonly count: number; readonly limit: PictureLimit } | null;
}

// What the reader of a thread is told when a turn fails, with how to get past it.
export function renderTurnFailure(reason: FailureReason, facts: TurnFailureFacts): string {
  const retry = facts.canWriteAgain ? ' Write again to retry.' : '';
  const pictures = renderPictures(facts);

  return match(reason)
    .returnType<string>()
    .with(
      { kind: 'output-cap' },
      () =>
        `The model reached its output limit without replying, even after nixie rebuilt the conversation.${retry}`,
    )
    .with(
      { kind: 'overflow-after-rebuild' },
      (refused) =>
        `The newest message or tool result is larger than the model's context window, which is ${String(refused.contextWindow)} tokens. Choose a model with a larger window, or forget the oversized record.${pictures}`,
    )
    .with(
      { kind: 'too-many-pictures' },
      (refused) =>
        `A message holds more pictures than one request to this model carries, which is ${renderPictureLimit(refused.limit)}, so nixie sent nothing. Send fewer or smaller pictures.`,
    )
    .with(
      { kind: 'request-too-large' },
      (request) =>
        `This request holds ${String(request.bytes)} bytes, more than the ${String(request.limitBytes)} bytes that nixie sends a model at once, so nixie did not send it. Forget the longest message or result in it${facts.canWriteAgain ? ', or start fresh' : ''}.`,
    )
    .with(
      { kind: 'unanswered' },
      (unanswered) =>
        `nixie could not answer: ${facts.outOfMemory ?? `the model did not answer ${unanswered.count} requests in a row`}.${retry}`,
    )
    .with({ kind: 'model' }, (model) => {
      const text = renderModelFailure(model.error, facts.canWriteAgain);

      return model.error === 'invalid_request' ? `${text}${pictures}` : text;
    })
    .exhaustive();
}

// A model may refuse a request for its pictures and not say so.
function renderPictures(facts: TurnFailureFacts): string {
  const pictures = facts.pictures;

  if (pictures === null) {
    return '';
  }

  const held = pictures.count === 1 ? '1 picture' : `${String(pictures.count)} pictures`;

  return ` The request held ${held}, and nixie sends this model at most ${renderPictureLimit(pictures.limit)}.`;
}

function renderModelFailure(error: string, canWriteAgain: boolean): string {
  const retry = canWriteAgain ? ' Write again to retry.' : '';
  const afterFix = canWriteAgain ? ', then write again' : '';

  return match(error)
    .returnType<string>()
    .with(
      'billing',
      'quota',
      'account',
      () =>
        `nixie could not answer: the model provider refused the request for the account (billing, quota or account limits). Check the provider account${afterFix}.`,
    )
    .with(
      'model_not_found',
      () =>
        `nixie could not answer: the model provider has no such model. Check the configured model${afterFix}.`,
    )
    .with(
      'not_allowed',
      () =>
        `nixie could not answer: it may not contact the model. Check the model's address and what nixie's network settings allow${afterFix}.`,
    )
    .otherwise(
      () => `nixie could not answer: the model provider refused the request (${error}).${retry}`,
    );
}
