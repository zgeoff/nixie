import type { Actions } from '../test-utils/build-actions';
import type { LogForget } from './build-log-forget-tool';

export interface ActionsWithForget extends Actions {
  readonly forget: LogForget;
  readonly imageForget: LogForget;
}

// The forget tool needs the API context, which the other actions' tests have no use for, so the
// part adds it after the queue is built.
export function addLogForget(
  actions: Actions,
  forget: LogForget,
  imageForget: LogForget,
): ActionsWithForget {
  return {
    ...actions,
    forget,
    imageForget,
    connectors: new Map([
      ...actions.connectors,
      [forget.tool.name, forget.connector],
      [imageForget.tool.name, imageForget.connector],
    ]),
  };
}
