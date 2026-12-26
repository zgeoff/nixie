// Whether what a task was given covers an operation or a trigger: by its own name, or by its area,
// such as notebook for notebook.read.
export function isCovered(choice: readonly string[], name: string): boolean {
  return choice.some((chosen) => name === chosen || name.startsWith(`${chosen}.`));
}
