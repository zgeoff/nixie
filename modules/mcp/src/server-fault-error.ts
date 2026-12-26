// What a server did that nixie can't go on with. Its message holds no word of the server.
export class ServerFaultError extends Error {
  constructor(reason: string) {
    super(reason);

    this.name = 'ServerFaultError';
  }
}
