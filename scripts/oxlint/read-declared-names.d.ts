interface Namer {
  // what a report calls it
  readonly name: string;

  // the folders under modules/ whose names it may use
  readonly mayName: ReadonlySet<string>;

  // for a file of the web client: its folder of pages, or null outside them
  readonly pages?: string | null;
}

interface DeclaredNames {
  readonly findOwner: (text: string) => string | null;
  readonly findRouteOwner: (text: string) => string | null;
  readonly readNamer: (file: string) => Namer | null;
}

export declare function readDeclaredNames(root?: string): DeclaredNames;
