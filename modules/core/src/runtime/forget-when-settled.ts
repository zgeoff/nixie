export async function forgetWhenSettled(
  passes: Map<Promise<void>, string>,
  pass: Promise<void>,
): Promise<void> {
  await pass;

  passes.delete(pass);
}
