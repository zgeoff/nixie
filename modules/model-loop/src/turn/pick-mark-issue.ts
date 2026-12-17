// A namespace, an ID and a whole version, such as memory:k3f9@4: the loop stores marks in the
// clear, so a mark may hold nothing else.
const MARK = /^[a-z][a-z0-9-]{0,31}:[A-Za-z0-9_-]{1,64}@(?:0|[1-9][0-9]{0,15})$/u;

// What is wrong with a context block's or a tool result's marks, or null.
export function pickMarkIssue(marks: readonly string[]): string | null {
  const bad = marks.find((mark) => !MARK.test(mark));

  return bad === undefined
    ? null
    : `a mark is not <namespace>:<id>@<version>, such as memory:k3f9@4 (it has ${String(bad.length)} characters)`;
}
