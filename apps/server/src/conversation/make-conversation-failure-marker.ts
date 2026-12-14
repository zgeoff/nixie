import { SandboxHostError } from '@heynixie/sandbox';
import { ModelAPIError } from '@heynixie/sessions/turn';
import { StepFailedError } from '@heynixie/tasks/runner';
import type { StepErrored } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import type { StartState } from '../utils/build-start-state';
import { formatFailedTurns } from '../utils/format-failed-turns';

export function makeConversationFailureMarker(
  state: Pick<StartState, 'update'>,
): (errored: StepErrored) => void {
  return (errored) => {
    if (errored.taskID !== conversationTaskID) {
      return;
    }

    if (
      errored.errors >= errored.errorLimit ||
      (errored.error instanceof StepFailedError && errored.error.reason === 'model_auth') ||
      errored.nextState === 'waiting'
    ) {
      state.update({
        turns: {
          isReady: false,
          reason: formatFailureReason(errored),
        },
      });
    }
  };
}

function formatFailureReason(errored: StepErrored): string {
  const count = formatFailedTurns(errored.errors);

  if (errored.error instanceof StepFailedError && errored.error.reason === 'model_auth') {
    return `${count}, the last because the model API refused the credential`;
  }

  if (errored.error instanceof ModelAPIError) {
    return `${count}, the last because the model API refused the call with ${errored.error.kind}`;
  }

  return errored.error instanceof SandboxHostError
    ? `${count}, the last at the sandbox host with ${errored.error.code}`
    : count;
}
