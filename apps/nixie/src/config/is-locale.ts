// Whether the text has the shape of a BCP 47 language tag: a language, then subtags such as a script, a
// region or a variant, with no singleton last. The built-in validators refuse some registered tags,
// such as zh-cmn-Hans, so it checks only the shape.
export function isLocale(value: string): boolean {
  const [first = '', ...rest] = value.split('-');

  if (!/^(?:[A-Za-z]{2,8}|[ix])$/u.test(first)) {
    return false;
  }

  return rest.every((subtag, index) =>
    subtag.length === 1
      ? /^[A-Za-z0-9]$/u.test(subtag) && index < rest.length - 1
      : /^[A-Za-z0-9]{2,8}$/u.test(subtag),
  );
}
