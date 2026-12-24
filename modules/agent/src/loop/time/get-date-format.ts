const formats = new Map<string, Intl.DateTimeFormat>();

// The format of a message's time in the zone, which throws for a zone the runtime doesn't know. Making
// one takes far longer than using it, and a request shows a time on each message.
export function getDateFormat(zone: string): Intl.DateTimeFormat {
  const cached = formats.get(zone);

  if (cached !== undefined) {
    return cached;
  }

  const created = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  formats.set(zone, created);

  return created;
}
