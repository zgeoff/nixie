// What a loop step's request throws before it stores anything when an earlier request of the same
// step abandoned its guest's stop: the step's sandbox is being removed, so the step ends held and
// the next step sends the request from a new sandbox.
export class SandboxAbandonedError extends Error {
  constructor(sandboxID: string) {
    super(`the sandbox ${sandboxID} of an abandoned guest is being removed`);

    this.name = 'SandboxAbandonedError';
  }
}
