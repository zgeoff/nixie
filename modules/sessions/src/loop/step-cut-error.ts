// What a loop step's write throws once a forget has finished after the step's claim, or has
// removed the key of the opening the step read. The step then stores nothing more and ends held.
export class StepCutError extends Error {
  constructor() {
    super('a forget finished after this step began, so the step stores nothing more');

    this.name = 'StepCutError';
  }
}
