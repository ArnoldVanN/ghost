import { type Database, schema } from '@ghost/db';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DATABASE } from '../../database/database.module.js';
import { UserNotFoundError } from '../../lib/users/users.errors.js';
import { sameName } from '../../lib/db/sql.js';
import { primaryEmailProven } from '../../lib/users/email-verification.js';

@Injectable()
export class UsersService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly config: ConfigService,
  ) {}

  async getUserById(userId: string) {
    const [user] = await this.database
      .select()
      .from(schema.user)
      .where(eq(schema.user.id, userId));
    if (!user) throw new UserNotFoundError(userId);
    return user;
  }

  /** Every address that resolves to an account: the one Better Auth signs it in with, plus the extras. Unverified ones are left out - they are claims, not proof - except a primary where the instance verifies none. */
  async listVerifiedEmails(user: { id: string; email: string }) {
    return (await this.verifiedEmailsByUser([user.id])).get(user.id) ?? [];
  }

  async verifiedEmailsByUser(
    userIds: string[],
  ): Promise<Map<string, string[]>> {
    const wanted = [...new Set(userIds)];
    const byUser = new Map<string, string[]>();
    if (wanted.length === 0) return byUser;

    const [users, extras] = await Promise.all([
      this.database
        .select({
          id: schema.user.id,
          email: schema.user.email,
          proven: primaryEmailProven(this.config),
        })
        .from(schema.user)
        .where(inArray(schema.user.id, wanted)),
      this.database
        .select({
          userId: schema.userEmail.userId,
          email: schema.userEmail.email,
        })
        .from(schema.userEmail)
        .where(
          and(
            inArray(schema.userEmail.userId, wanted),
            eq(schema.userEmail.verified, true),
          ),
        ),
    ]);

    for (const user of users) {
      byUser.set(user.id, user.proven ? [user.email.toLowerCase()] : []);
    }
    for (const extra of extras) {
      byUser.get(extra.userId)?.push(extra.email);
    }

    return byUser;
  }

  async getUserByUsername(username: string) {
    const [user] = await this.database
      .select()
      .from(schema.user)
      .where(sameName(schema.user.username, username));
    if (!user) throw new UserNotFoundError(username);
    return user;
  }

  /** The id of the user called `username` in any case, or null when there is none: a filter on someone who does not exist matches nothing rather than failing. */
  async findUserId(username: string) {
    const [user] = await this.database
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(sql`lower(${schema.user.username}) = lower(${username})`);
    return user?.id ?? null;
  }
}
