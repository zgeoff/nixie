import type { Failure } from './types';

export class ProjectError extends Error {
  override readonly name = 'ProjectError';

  readonly failure: Failure;

  constructor(failure: Failure) {
    super(failure.error);

    this.failure = failure;
  }
}
