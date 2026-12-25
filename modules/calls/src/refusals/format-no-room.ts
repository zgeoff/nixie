interface NoRoomToday {
  readonly period: 'day' | 'week' | 'month';
  readonly resetsOn: string | null;
  readonly today: string;
}

// Says when calls work again. A date in another year has its year too.
export function formatNoRoom(room: NoRoomToday): string {
  if (room.resetsOn === null) {
    return "Calls have stopped, and a new day won't start them again. The Spending page says why and what to do.";
  }

  const isThisYear = room.resetsOn.slice(0, 4) === room.today.slice(0, 4);

  const date = new Date(`${room.resetsOn}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
    ...(isThisYear ? {} : { year: 'numeric' }),
  });

  return `Calls have stopped until ${date}, because of their allowance for the ${room.period}. The Spending page says more.`;
}
