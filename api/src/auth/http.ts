const first = (value: unknown) => String(value ?? '').split(',')[0].trim();

/** Öffentliche Basis-URL. Hinter einem Proxy per PUBLIC_URL oder X-Forwarded-* bestimmt. */
export function baseUrl(req: any): string {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const proto = first(req.headers['x-forwarded-proto']) || req.protocol;
  const host = first(req.headers['x-forwarded-host']) || req.headers.host;
  return `${proto}://${host}`;
}

export function isLoopback(url: URL): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

/** Ohne Zugriffsschutz darf keine fremde Webseite im Browser des Nutzers mitlesen. */
export function originAllowed(req: any, isProtected: boolean): boolean {
  const origin = req.headers.origin;
  if (!origin || isProtected) return true;
  try {
    const url = new URL(origin);
    return isLoopback(url) || url.host === new URL(baseUrl(req)).host;
  } catch {
    return false;
  }
}
