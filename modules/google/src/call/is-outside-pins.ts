// True when the run's pins leave out the connection, so a call that names it is the decision
// point's to deny and nothing may read the connection's account first.
export function isOutsidePins(connection: string, pinned: readonly string[] | undefined): boolean {
  return pinned !== undefined && !pinned.includes(connection);
}
