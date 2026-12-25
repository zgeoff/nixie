// The key of the time at which nixie looks at an account again. A key fires once, so it holds the time
// of the break or of the end that it is about.
export function toTimerKey(topic: 'broken' | 'ending', accountID: string, aboutMs: number): string {
  return `${topic}/${accountID}/${String(aboutMs)}`;
}
