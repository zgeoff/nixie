// v1's table of its do not disturb switch, with its one row, or none for a switch never set.
export function buildV1DoNotDisturbSQL(isOn: number | null): readonly string[] {
  return [
    'create table if not exists call_do_not_disturb (id integer primary key check (id = 1), is_on integer not null, updated_sequence integer not null) strict',
    ...(isOn === null ? [] : [`insert into call_do_not_disturb values (1, ${String(isOn)}, 1)`]),
  ];
}
