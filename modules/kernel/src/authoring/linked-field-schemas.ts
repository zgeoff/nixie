// The field schema behind each JSON Schema that a listing shows, by the shown one. The two differ in
// what only the walk may read, so a model and a client never see it.
export const linkedFieldSchemas = new WeakMap<object, () => unknown>();
