/** Reads an address as an area page's: two or three words under the prefix. */
export function readAreaPath(pathname: string): string | null {
  if (!pathname.startsWith("/of/")) return null;
  const words = pathname.slice(4).replace(/\/+$/, "").split("/");
  if (words.length < 2 || words.length > 3) return null;
  return words.every((one) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(one)) ? words.join("/") : null;
}
