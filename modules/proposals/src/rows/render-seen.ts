// What the assistant reads about whether the owner has had a pending card on screen.
export function renderSeen(firstSeenAt: number | null): string {
  return firstSeenAt === null ? 'not seen yet' : `seen ${new Date(firstSeenAt).toISOString()}`;
}
