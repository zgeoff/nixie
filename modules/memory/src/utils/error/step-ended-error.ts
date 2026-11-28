export class StepEndedError extends Error {
  override readonly name = 'StepEndedError';

  readonly code = 'STEP_ENDED';

  constructor() {
    super('the step that made this call has ended, so it proposed nothing');
  }
}
