// the URN the mock monitor gives a resource that the component parents, in the stack and project
// the tests set
export function buildChildURN(type: string, name: string): string {
  return `urn:pulumi:test::assistant::heynixie:k8s:Nixie$${type}::${name}`;
}
