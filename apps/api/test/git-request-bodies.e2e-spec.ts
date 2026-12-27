import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync, gzipSync } from 'node:zlib';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { hasBackends, signUp, startApp } from './harness.js';

/** Anyone may send a git request body to a public repository, so what one leaves on disk is bounded and always removed. */
describe.skipIf(!hasBackends)('git request bodies', () => {
  let app: INestApplication;
  let origin: string;
  let spools: string;
  let url: string;
  const spooled = () =>
    readdirSync(spools).filter((name) => name.startsWith('ghost-git-'));

  beforeAll(async () => {
    spools = mkdtempSync(path.join(tmpdir(), 'ghost-e2e-spools-'));
    vi.stubEnv('TMPDIR', spools);
    ({ app, origin } = await startApp());
    const username = `bodies${Date.now()}`;
    const owner = await signUp(app, username);
    await request(app.getHttpServer())
      .post('/api/repositories')
      .set('cookie', owner.cookie)
      .send({ name: 'open', visibility: 'public', readme: true })
      .expect(201);
    url = `${origin}/${username}/open.git/git-upload-pack`;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    vi.unstubAllEnvs();
    if (spools) rmSync(spools, { recursive: true, force: true });
  });

  it('refuses one that inflates past the limit, saying why', async () => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-encoding': 'gzip' },
      body: gzipSync(Buffer.alloc(101 * 1024 * 1024)),
    });
    expect(response.status).toBe(413);
    expect((await response.json()).message).toMatch(/larger than/);
    await vi.waitFor(() => expect(spooled()).toEqual([]));
  }, 30_000);

  it('still reads a compressed fetch request', async () => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-encoding': 'gzip', 'git-protocol': 'version=2' },
      body: gzipSync('0014command=ls-refs\n00010000'),
    });
    expect(response.status).toBeLessThan(300);
    expect(await response.text()).toContain('refs/heads/');
    await vi.waitFor(() => expect(spooled()).toEqual([]));
  });

  it('removes what a client that went away had sent', async () => {
    const text = Buffer.alloc(100_000, 'x');
    for (const [encoding, body] of [
      ['gzip', gzipSync(text)],
      ['deflate', deflateSync(text)],
      [undefined, text],
    ] as const) {
      const sending = httpRequest(url, {
        method: 'POST',
        headers: {
          'content-length': '1000000',
          ...(encoding && { 'content-encoding': encoding }),
        },
      });
      sending.on('error', () => {});
      sending.write(body.subarray(0, 100));
      await vi.waitFor(() => expect(spooled()).toHaveLength(1));
      sending.destroy();
      await vi.waitFor(() =>
        expect([encoding, spooled()]).toEqual([encoding, []]),
      );
    }
  });
});
