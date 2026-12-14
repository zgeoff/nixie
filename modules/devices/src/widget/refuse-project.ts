import type { Failure } from '@heynixie/projects';
import { refuseWidget } from './refuse-widget';
import type { WidgetRefusal } from './types';

export function refuseProject(failure: Failure): WidgetRefusal {
  const code = failure.error.toUpperCase();

  if (failure.error === 'stale') {
    return refuseWidget(code, 'Read this draft before editing.', {
      revision: failure.current.revision,
    });
  }

  if (failure.error === 'too_large') {
    return refuseWidget(code, `The ${failure.limit} storage limit would be exceeded.`);
  }

  return refuseWidget(
    code,
    `Project operation failed (${failure.error}). Check the path and revision.`,
  );
}
