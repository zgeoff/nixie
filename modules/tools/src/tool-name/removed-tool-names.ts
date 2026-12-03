// The tools that an earlier release registered and no release registers now. A stored form or an
// effects override that still names one is dropped where it is read, so a deployment that kept the
// name still starts.
export const removedToolNames: ReadonlySet<string> = new Set(['memory.export']);
