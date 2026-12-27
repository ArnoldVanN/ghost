import { schema } from '@ghost/db';
import type { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';

/** Self-hosters without mail configured keep email verification off. */
export function emailVerificationEnabled(config: ConfigService): boolean {
  return config.get<string>('EMAIL_VERIFICATION_ENABLED') === 'true';
}

/** Whether a `user` row's own address may stand for the account behind commits. Without email verification no address is ever proven, so all are taken at their word. */
export const primaryEmailProven = (config: ConfigService) =>
  emailVerificationEnabled(config)
    ? sql<boolean>`${schema.user.emailVerified}`
    : sql<boolean>`true`;
