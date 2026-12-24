export interface LogPlace {
  // names one start of the program
  readonly start: string;

  // how many of its lines the reader has
  readonly after: number;
}

export interface LogSlice extends LogPlace {
  readonly lines: string[];
}

export interface Log {
  readonly add: (line: string) => void;

  // The lines after a place in the log, once there is one or the wait ends. A place in the log of an
  // earlier start of the program reads this one from its first line.
  readonly readAfter: (place: LogPlace) => Promise<LogSlice>;
}

const maxLines = 1000;

export function createLog(waitMs: number): Log {
  const start = crypto.randomUUID();
  const lines: string[] = [];

  return {
    add: (line) => {
      lines.push(line);
    },
    readAfter: async (place) => {
      const from = place.start === start ? place.after : 0;
      const deadlineMs = performance.now() + waitMs;

      while (lines.length <= from && performance.now() < deadlineMs) {
        await Bun.sleep(100);
      }

      const slice = lines.slice(from, from + maxLines);

      return { start, after: from + slice.length, lines: slice };
    },
  };
}
