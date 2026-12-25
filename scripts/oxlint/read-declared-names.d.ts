interface Namer {
  // what a report calls it
  readonly name: string;

  // the folders under modules/ whose names it may use
  readonly mayName: ReadonlySet<string>;
}

interface DeclaredNames {
  readonly findOwner: (text: string) => string | null;
  readonly readNamer: (file: string) => Namer | null;
}

export declare function readDeclaredNames(root?: string): DeclaredNames;
