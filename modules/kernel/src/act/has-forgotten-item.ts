import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import type { JudgedImpact } from '../types.ts';

interface ForgettingRequest {
  readonly installed: Pick<InstalledOperation, 'feature'>;
  readonly impact: Pick<JudgedImpact, 'uses'>;
}

// Whether an apply forgot something of the operation's own feature, or something it says it uses,
// such as a message that another feature keeps. A key that goes with a disconnect is neither.
export function hasForgottenItem(
  request: ForgettingRequest,
  forgotten: readonly SubjectRef[],
): boolean {
  const uses = request.impact.uses ?? [];

  return forgotten.some(
    (subject) =>
      subject.type.startsWith(`${request.installed.feature}.`) ||
      uses.some((used) => used.type === subject.type && used.id === subject.id),
  );
}
