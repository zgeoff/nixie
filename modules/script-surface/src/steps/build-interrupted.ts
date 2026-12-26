// How a script ends whose turn the user interrupted.
export function buildInterrupted(ownerName: string) {
  return { state: 'stopped', why: `${ownerName} interrupted the turn that ran it` } as const;
}
