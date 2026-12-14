export type ProjectRecordKind = 'project.committed';

declare module '@heynixie/log/records' {
  interface RecordKinds {
    'project.committed': true;
  }
}
