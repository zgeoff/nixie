// An invented operation that posts a message, for the tests of what sends and keeps messages, which
// hold for any such operation.
declare module '@heynixie/contract' {
  interface Operations {
    readonly 'garden.post': {
      readonly input: {
        readonly text: string;
        readonly pasted?: readonly {
          readonly start: number;
          readonly end: number;
          readonly source: 'pasted' | 'dropped';
        }[];
        readonly files?: readonly string[];
        readonly zone?: string;
        readonly writtenAtMs?: number;
      };
      readonly output: {
        readonly messageID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'no-file' | 'too-many-files';
            readonly fileID: string;
          }
        | {
            readonly kind: 'agent-left';
          };
    };
  }
}
