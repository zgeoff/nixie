// The moment that v1 kept of its conversation, from the user's first message to the reply that sends
// a file, with a message that v1 lost and a tool use between them.
export interface CombinedV1Moment {
  readonly momentID: string;
  readonly shortID: string;
  readonly title: string;
  readonly note: string;
  readonly reflection: {
    readonly reflectionID: string;
    readonly model: string;
    readonly text: string;
  };
  readonly toolUse: {
    readonly tool: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly result: Readonly<Record<string, unknown>>;
  };
}

export function buildCombinedMoment(): CombinedV1Moment {
  return {
    momentID: 'aaaaaaaa-0000-4000-8000-000000000081',
    shortID: 'meterplan1',
    title: 'Why the meter gets read by hand',
    note: 'Ask again when the new meter comes.',
    reflection: { reflectionID: 'refl000001', model: 'brook-large', text: 'The reader broke.' },
    toolUse: {
      tool: 'notebook.read',
      input: { noteID: 'meternote1' },
      result: { body: 'Read it by hand.' },
    },
  };
}
