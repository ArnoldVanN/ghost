import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { type Database, schema } from '@ghost/db';
import type { INestApplication } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DATABASE } from '../src/database/database.module.js';
import type { Auth } from '../src/lib/auth.js';
import { SshKeysService } from '../src/resources/ssh-keys/ssh-keys.service.js';
import { SshSigningKeysService } from '../src/resources/ssh-signing-keys/ssh-signing-keys.service.js';
import { hasBackends, signUp, startApp } from './harness.js';

type Account = Awaited<ReturnType<typeof signUp>> & { username: string };

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** SSH keys an OAuth app adds for a user: they reach no further than the app's token did, and go when the app does. */
describe.skipIf(!hasBackends)('SSH keys OAuth apps add', () => {
  let app: INestApplication;
  let db: Database;
  let user: Account;
  let developer: Account;
  let keys: string;
  let sshPort: number;
  let generated = 0;
  const stamp = Date.now();
  const api = () => request(app.getHttpServer());
  const auth = () => app.get<AuthService<Auth>>(AuthService).api;

  const keyPair = () => {
    const file = path.join(keys, `key${++generated}`);
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', file]);
    return { file, line: readFileSync(`${file}.pub`, 'utf8') };
  };
  const createApp = async (organization?: string) =>
    (
      await api()
        .post(
          organization
            ? `/api/organizations/${organization}/oauth-apps`
            : '/api/oauth-apps',
        )
        .set('cookie', developer.cookie)
        .send({
          name: 'Key tool',
          homepageUrl: 'https://tool.example',
          callbackUrls: ['https://tool.example/callback'],
        })
        .expect(201)
    ).body.clientId as string;
  /** Adds an authentication and a signing key as the app would, with a token holding `scopes`. */
  const addKeys = async (who: Account, clientId: string, scopes: string[]) => {
    const { key } = await auth().createApiKey({
      body: {
        userId: who.userId,
        permissions: {
          scopes: ['write:public_key', 'write:ssh_signing_key', ...scopes],
        },
        metadata: { oauthClientId: clientId },
      },
    });
    const pair = keyPair();
    for (const route of ['keys', 'ssh_signing_keys'])
      await api()
        .post(`/api/v3/user/${route}`)
        .set('authorization', `token ${key}`)
        .send({ title: clientId, key: pair.line })
        .expect(201);
    return pair.file;
  };
  const titles = async (who: Account) => {
    const [authentication, signing] = await Promise.all([
      db
        .select({ title: schema.userSshKey.title })
        .from(schema.userSshKey)
        .where(eq(schema.userSshKey.userId, who.userId)),
      db
        .select({ title: schema.userSshSigningKey.title })
        .from(schema.userSshSigningKey)
        .where(eq(schema.userSshSigningKey.userId, who.userId)),
    ]);
    return {
      authentication: authentication.map(({ title }) => title),
      signing: signing.map(({ title }) => title),
    };
  };
  // The server runs in this process, so git must not block the event loop.
  const git = (file: string, ...args: string[]) =>
    promisify(execFile)('git', args, {
      cwd: keys,
      env: {
        ...process.env,
        GIT_SSH_COMMAND: `ssh -i ${file} -o IdentitiesOnly=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR`,
      },
    });
  const remote = (repo: string) =>
    `ssh://git@127.0.0.1:${sshPort}/${user.username}/${repo}.git`;
  const push = (file: string, repo: string) =>
    git(file, 'push', remote(repo), 'HEAD:refs/heads/main');

  beforeAll(async () => {
    keys = mkdtempSync(path.join(tmpdir(), 'ghost-e2e-app-keys-'));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: keys });
    execFileSync(
      'git',
      [
        '-c',
        'user.name=E2E',
        '-c',
        'user.email=e2e@example.com',
        'commit',
        '-q',
        '--allow-empty',
        '-m',
        'first',
      ],
      { cwd: keys },
    );
    sshPort = await freePort();
    ({ app } = await startApp({
      GIT_SSH_HOST_KEY: readFileSync(keyPair().file, 'utf8'),
      GIT_SSH_PORT: String(sshPort),
    }));
    db = app.get<Database>(DATABASE);
    const account = async (username: string) => ({
      ...(await signUp(app, username)),
      username,
    });
    user = await account(`keyuser${stamp}`);
    developer = await account(`keydev${stamp}`);
    for (const visibility of ['public', 'private'])
      await api()
        .post('/api/repositories')
        .set('cookie', user.cookie)
        .send({ name: visibility, visibility })
        .expect(201);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    if (keys) rmSync(keys, { recursive: true, force: true });
  });

  it('reach only what the token that added them could', async () => {
    const clientId = await createApp();
    const none = await addKeys(user, clientId, []);
    await git(none, 'ls-remote', remote('public'));
    await expect(git(none, 'ls-remote', remote('private'))).rejects.toThrow(
      /Repository not found/,
    );
    await expect(push(none, 'public')).rejects.toThrow(
      /Insufficient permissions/,
    );
    await expect(push(none, 'private')).rejects.toThrow(/Repository not found/);

    const publicOnly = await addKeys(user, clientId, ['public_repo']);
    await push(publicOnly, 'public');
    await expect(push(publicOnly, 'private')).rejects.toThrow(
      /Repository not found/,
    );

    const all = await addKeys(user, clientId, ['repo']);
    await push(all, 'private');
    await git(all, 'ls-remote', remote('private'));
  }, 60_000);

  it('keep full access when added in settings', async () => {
    const own = keyPair();
    await api()
      .post('/api/ssh-keys')
      .set('cookie', user.cookie)
      .send({ title: 'mine', publicKey: own.line })
      .expect(201);
    await git(own.file, 'ls-remote', remote('private'));
  }, 60_000);

  it('go when the user revokes the app, and only that user’s', async () => {
    const revoked = await createApp();
    const kept = await createApp();
    const file = await addKeys(user, revoked, ['repo']);
    await addKeys(user, kept, ['repo']);
    await addKeys(developer, revoked, ['repo']);

    await api()
      .delete(`/api/oauth-apps/authorized/${revoked}`)
      .set('cookie', user.cookie)
      .expect(204);

    const left = await titles(user);
    expect(left.authentication).not.toContain(revoked);
    expect(left.signing).not.toContain(revoked);
    expect(left.authentication).toContain(kept);
    expect(left.signing).toContain(kept);
    expect(await titles(developer)).toEqual({
      authentication: [revoked],
      signing: [revoked],
    });
    await expect(git(file, 'ls-remote', remote('private'))).rejects.toThrow(
      /Permission denied/,
    );
  }, 60_000);

  it('go for every user when the app is deleted', async () => {
    const clientId = await createApp();
    await addKeys(user, clientId, ['repo']);
    await api()
      .delete(`/api/oauth-apps/${clientId}`)
      .set('cookie', developer.cookie)
      .expect(204);
    const left = await titles(user);
    expect(left.authentication).not.toContain(clientId);
    expect(left.signing).not.toContain(clientId);
  });

  it('go with the organization that owned the app', async () => {
    const slug = `keyorg${stamp}`;
    const headers = new Headers({ cookie: developer.cookie });
    const { id: organizationId } = (await auth().createOrganization({
      body: { name: 'Key Org', slug },
      headers,
    }))!;
    const clientId = await createApp(slug);
    await addKeys(user, clientId, ['repo']);
    await auth().deleteOrganization({ body: { organizationId }, headers });
    const left = await titles(user);
    expect(left.authentication).not.toContain(clientId);
    expect(left.signing).not.toContain(clientId);
  });

  it('are refused once the app’s token is gone, even while it is going', async () => {
    const clientId = await createApp();
    const { id } = await auth().createApiKey({
      body: {
        userId: user.userId,
        permissions: { scopes: ['write:public_key'] },
        metadata: { oauthClientId: clientId },
      },
    });
    const add = (service: 'authentication' | 'signing') =>
      service === 'authentication'
        ? app
            .get(SshKeysService, { strict: false })
            .add(user.userId, keyPair().line, clientId, {
              clientId,
              scopes: [],
            })
        : app
            .get(SshSigningKeysService, { strict: false })
            .add(user.userId, keyPair().line, clientId, clientId);

    const adding: Promise<unknown>[] = [];
    await db.transaction(async (tx) => {
      await tx.delete(schema.apikey).where(eq(schema.apikey.id, id));
      adding.push(
        ...(['authentication', 'signing'] as const).map((service) =>
          add(service).then(
            () => 'added',
            () => 'refused',
          ),
        ),
      );
      const early = await Promise.race([
        ...adding,
        new Promise((resolve) => setTimeout(resolve, 300, 'waiting')),
      ]);
      expect(early).toBe('waiting');
    });
    expect(await Promise.all(adding)).toEqual(['refused', 'refused']);
    const left = await titles(user);
    expect([...left.authentication, ...left.signing]).not.toContain(clientId);
  });
});
