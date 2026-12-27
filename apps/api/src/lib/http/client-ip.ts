import { isIPv6 } from 'node:net';

import type { Request } from 'express';

/** The client a request came from, for counting it: Railway's edge sets `X-Real-IP`; elsewhere `req.ip` reads `X-Forwarded-For` only from the proxies `trust proxy` names. The web server forwards both when it calls the API for a page. An IPv6 client is its /64, the smallest network handed out, since one host can take any address in it. */
export function clientIp(
  request: Pick<Request, 'headers' | 'ip'>,
  onRailway = Boolean(process.env.RAILWAY_SERVICE_ID),
) {
  const header = onRailway ? request.headers['x-real-ip'] : undefined;
  const first = (Array.isArray(header) ? header[0] : header)
    ?.split(',')[0]
    ?.trim();
  const address = (first || request.ip || 'unknown').replace(/%.*$/, '');
  if (!isIPv6(address)) return address;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1]!;
  // A URL spells every form of an address one way, with a dotted tail written in hex.
  const [head = '', tail] = new URL(`http://[${address}]`).hostname
    .slice(1, -1)
    .split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const after = tail ? tail.split(':') : [];
    while (groups.length + after.length < 8) groups.push('0');
    groups.push(...after);
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}
