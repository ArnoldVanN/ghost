import { once } from 'node:events';
import { connect, createServer, type AddressInfo } from 'node:net';

import type { ConfigService } from '@nestjs/config';
import ssh2 from 'ssh2';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SshKeysService } from '../../../resources/ssh-keys/ssh-keys.service.js';
import {
  LOGIN_GRACE_MS,
  MAX_PENDING_LOGINS,
} from '../../../lib/git/ssh/login-limits.js';
import { SshServerService } from './ssh-server.service.js';

const HOST = '127.0.0.1';

async function freePort() {
  const server = createServer().listen(0, HOST);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

const refused = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, HOST);
    socket.on('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => resolve(true));
  });

describe('SshServerService', () => {
  let port: number;
  let service: SshServerService;
  const { private: privateKey, public: publicKey } =
    ssh2.utils.generateKeyPairSync('ed25519');
  const keys = {
    findByFingerprint: async () => ({
      id: 'ssh_spec',
      userId: 'user_spec',
      publicKey: publicKey.split(' ')[1],
    }),
    markUsed: async () => {},
  } as unknown as SshKeysService;
  const open = async () => {
    const socket = connect(port, HOST);
    socket.on('error', () => {});
    socket.resume();
    await once(socket, 'data');
    return socket;
  };

  beforeEach(async () => {
    port = await freePort();
    const values: Record<string, unknown> = {
      GIT_SSH_HOST_KEY: ssh2.utils.generateKeyPairSync('ed25519').private,
      GIT_SSH_PORT: port,
    };
    const config = {
      get: (name: string, fallback?: unknown) => values[name] ?? fallback,
    } as unknown as ConfigService;
    const unused = {} as never;
    service = new SshServerService(
      config,
      keys,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
    );
    service.onModuleInit();
    await vi.waitFor(async () => expect(await refused(port)).toBe(false));
  });
  afterEach(() => service.onApplicationShutdown());

  it('stops listening, so nothing keeps the process alive', async () => {
    await service.onApplicationShutdown();

    expect(await refused(port)).toBe(true);
  });

  it('closes a connection that never got as far as speaking SSH', async () => {
    const socket = connect(port, HOST);
    socket.resume();
    await once(socket, 'data');

    const started = performance.now();
    await Promise.all([once(socket, 'close'), service.onApplicationShutdown()]);

    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('closes a connection that takes too long to log in, and leaves one that has alone', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const silent = await open();
      const client = new ssh2.Client();
      client.connect({ host: HOST, port, username: 'git', privateKey });
      await once(client, 'ready');
      const ended = vi.fn();
      client.on('close', ended);

      const closed = once(silent, 'close');
      vi.advanceTimersByTime(LOGIN_GRACE_MS);
      await closed;
      expect(ended).not.toHaveBeenCalled();
      client.end();
    } finally {
      vi.useRealTimers();
    }
  });

  it('makes room for a new connection by closing the one that has waited longest', async () => {
    const [oldest, next] = [await open(), await open()];
    for (let i = 2; i < MAX_PENDING_LOGINS; i++) await open();
    expect(oldest.destroyed).toBe(false);

    const closed = once(oldest, 'close');
    const newest = await open();
    await closed;
    expect([next.destroyed, newest.destroyed]).toEqual([false, false]);
  });

  it('closes a client that is connected', async () => {
    const client = new ssh2.Client();
    // Asked for a key once the encrypted connection is up, and never answering keeps it open.
    await new Promise<void>((resolve) =>
      client.connect({
        host: HOST,
        port,
        username: 'git',
        authHandler: () => resolve(),
      }),
    );

    const started = performance.now();
    await Promise.all([once(client, 'close'), service.onApplicationShutdown()]);

    expect(performance.now() - started).toBeLessThan(2000);
  });
});
