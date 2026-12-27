import { describe, expect, it } from 'vitest';

import { clientIp } from './client-ip.js';

describe('clientIp', () => {
  it('reads X-Real-IP on Railway and ignores X-Forwarded-For there', () => {
    expect(
      clientIp(
        {
          headers: { 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '9.9.9.9' },
          ip: '10.0.0.1',
        },
        true,
      ),
    ).toBe('1.1.1.1');
  });

  it('leaves the headers to trust proxy elsewhere', () => {
    expect(
      clientIp(
        {
          headers: { 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' },
          ip: '10.0.0.1',
        },
        false,
      ),
    ).toBe('10.0.0.1');
  });

  it('counts every address of an IPv6 /64 as one client, however it is spelled', () => {
    const of = (ip: string) => clientIp({ headers: {}, ip }, false);
    for (const ip of [
      '2001:db8:a:b::1',
      '2001:0db8:000a:000b:ffff:ffff:ffff:ffff',
      '2001:DB8:A:B::',
      '2001:db8:a:b:1::2%eth0',
    ])
      expect([ip, of(ip)]).toEqual([ip, '2001:db8:a:b::/64']);
    expect(of('2001:db8:a:c::1')).toBe('2001:db8:a:c::/64');
    expect(of('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(of('::1')).toBe('0:0:0:0::/64');
  });

  it('reads an IPv4 address carried in an IPv6 one as itself', () => {
    expect(clientIp({ headers: {}, ip: '::ffff:203.0.113.7' }, false)).toBe(
      '203.0.113.7',
    );
  });

  it('falls back to the socket address without a header', () => {
    expect(clientIp({ headers: {}, ip: '10.0.0.1' }, false)).toBe('10.0.0.1');
  });
});
