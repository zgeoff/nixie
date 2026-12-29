export function isHEICPicture(file: Pick<File, 'name' | 'type'>): boolean {
  return /^image\/hei[cf](?:-sequence)?$/iu.test(file.type) || /\.hei[cf]$/iu.test(file.name);
}
