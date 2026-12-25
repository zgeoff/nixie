// v1's table of the searches of each day, created only when missing, then one row per day.
export function buildV1SearchCallsSQL(days: readonly string[]): readonly string[] {
  return [
    'create table if not exists search_calls (day text primary key, count integer not null check (count > 0)) strict',
    ...days.map((day) => `insert into search_calls values ('${day}', 3)`),
  ];
}
