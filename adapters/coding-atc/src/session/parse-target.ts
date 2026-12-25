export interface Target {
  readonly daemon: string;
  readonly targetID: string;
}

// A machine as you write it, the daemon and its target, such as studio/default. Null for another form.
export function parseTarget(text: string): Target | null {
  const slash = text.indexOf('/');
  const daemon = text.slice(0, slash);
  const targetID = text.slice(slash + 1);

  return slash <= 0 || targetID === '' ? null : { daemon, targetID };
}
