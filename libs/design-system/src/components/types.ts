// One thing nixie remembers. A shelf holds the memories of one topic.
export interface Memory {
  readonly id: string;
  readonly isPinned: boolean;

  // the whole memory
  readonly text: string;
  readonly owner: 'nixie' | 'user';

  // where it came from
  readonly source: string;
  readonly title: string;

  // how long it holds, only when it has an end
  readonly until?: string;

  // the user's own words
  readonly words: string;
}
