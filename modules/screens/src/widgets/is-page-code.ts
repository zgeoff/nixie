// Whether the file is a script or a style, which name other files.
export function isPageCode(path: string): boolean {
  return /\.(?:m?js|cjs|css)$/iu.test(path);
}
