// Thrown when a call to the service may have reached it and nixie got no answer that says so.
export class ServiceSilentError extends Error {
  constructor(reason: string) {
    super(`The coding service gave no clear answer: ${reason}.`);

    this.name = 'ServiceSilentError';
  }
}
