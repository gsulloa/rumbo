/** `true` si `pathname` es `href` o una subruta suya. Puro: lo usa la navegación y sus tests. */
export function isActivePath(pathname: string | null, href: string): boolean {
  if (pathname === null) return false;
  return pathname === href || pathname.startsWith(href + "/");
}
