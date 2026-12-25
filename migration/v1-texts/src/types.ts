// A text that v1 kept, with its words opened.
export interface V1Text {
  readonly textID: string;
  readonly shortID: string;
  readonly providerID: string;
  readonly receivedAtMs: number;
  readonly from: string;
  readonly body: string;

  // when v1 took it in
  readonly keptAtMs: number;

  // the v1 records that hold a copy of the words, its own among them
  readonly sequences: readonly number[];
}

export interface V1TextSource {
  readonly texts: readonly V1Text[];

  // the texts whose words v1 no longer holds, by whether you forgot them
  readonly forgottenCount: number;
  readonly lostCount: number;
  readonly claimCount: number;
}
