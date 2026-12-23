export type MenuPlace =
  | 'connections'
  | 'conversation'
  | 'devices'
  | 'files'
  | 'gallery'
  | 'memory'
  | 'moments'
  | 'notebook'
  | 'permissions'
  | 'reminders'
  | 'schedule'
  | 'spending'
  | 'tasks';

export interface Topic {
  readonly count: number;
  readonly id: string;

  // one level in, under the topic before it
  readonly isInside?: boolean;
  readonly name: string;
}

export type MemorySource = 'email' | 'guess' | 'told' | 'web';

// One thing nixie remembers
export interface Memory {
  // only when the words changed after nixie learned them, such as `9 November`
  readonly changedOn?: string;
  readonly id: string;

  // read before every reply
  readonly isKept: boolean;

  // kept out of every reply until the user brings it back
  readonly isPutAway: boolean;

  // the month, such as `October`
  readonly learnedIn: string;

  // the day, such as `6 October`
  readonly learnedOn: string;

  // what nixie read or heard, in its own words
  readonly quote?: string;
  readonly source: MemorySource;
  readonly text: string;
}
