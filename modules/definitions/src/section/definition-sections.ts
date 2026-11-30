import type { JSONObject } from '@heynixie/log/records';

// A fault in one file of a section, which never refuses the seed.
export interface SectionProblem {
  readonly path: string;
  readonly reason: string;
}

export interface ParsedSection {
  // null when no file of the section holds a setting
  readonly value: unknown;
  readonly problems: readonly SectionProblem[];

  // faults that refuse the seed, for a section whose files must all apply; absent, none
  readonly refusals?: readonly SectionProblem[];

  // the files that the parse applied
  readonly paths: ReadonlySet<string>;
}

// A folder of the definitions that a feature reads, and the settings it keeps in the snapshot. A
// feature that is off adds none, and its folder is then no definitions folder.
export interface DefinitionSection {
  // where the section's value sits in the stored form
  readonly key: string;
  readonly folder: string;

  // the first definitions format that reads the folder
  readonly minFormat: number;

  // the log event that reports each file the parse left unapplied
  readonly problemEvent: string;

  // true when a file of the folder that is not UTF-8 text refuses the seed, for a section whose
  // files must all apply; absent, such a file is reported in place of a refusal
  readonly refusesUnreadable?: boolean;

  // Never throws: a file that fails counts as absent, and its fault goes in `problems`, or in
  // `refusals` when the seed must stop.
  readonly parse: (texts: ReadonlyMap<string, string>) => ParsedSection;
  readonly toForm: (value: unknown) => JSONObject;

  // reads the section's value back from the stored form, or null when it holds none
  readonly parseForm: (form: unknown) => unknown;
}

let added: readonly DefinitionSection[] = [];
let kept: readonly string[] = [];

// The server sets the list at the start of each server, before any part starts. A feature that is
// off adds none.
export const definitionSections = {
  set: (sections: readonly DefinitionSection[]): void => {
    added = sections;
  },
  list: (): readonly DefinitionSection[] => added,

  // The folders that stay definitions folders while their feature is off, because a manifest may
  // keep a prompt part there. No section reads them, and their files stay unapplied.
  setKeptFolders: (folders: readonly string[]): void => {
    kept = folders;
  },
  listKeptFolders: (): readonly string[] => kept,
};
