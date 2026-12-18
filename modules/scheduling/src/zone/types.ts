export interface LocalDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export interface ZoneParts extends LocalDate {
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}
