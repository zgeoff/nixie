// An entry of places.yaml whose trust is a place rule, which belongs in a rules file.
export interface PlaceTrustWarning {
  readonly place: string;
  readonly trust: 'blocked' | 'read' | 'act';
}
