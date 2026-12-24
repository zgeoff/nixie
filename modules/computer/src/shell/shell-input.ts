import { z } from 'zod';

// The fields that several of the operations on commands and files take.
export const shellInput = {
  path: z
    .string()
    .min(1)
    .max(4096)
    .describe(
      "The path of the file from the folder of the computer's files, such as notes/plan.md.",
    ),
};

export const DISK_NOTE =
  " The computer keeps its files between uses, and isNewDisk says that it started empty. Its commands reach the web only through nixie's checks.";
