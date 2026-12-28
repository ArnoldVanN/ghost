/**
 * Rewraps every data key with SECRETS_MASTER_KEY, reading those that SECRETS_MASTER_KEY_PREVIOUS wrapped (0049). Safe beside a running API and safe to rerun: each data key is rewrapped in one update, and an API with both master keys configured reads every data key throughout.
 * node dist/scripts/rotate-master-key.js, after `nest build`
 */
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { DatabaseModule } from '../database/database.module.js';
import { errorMessage } from '../lib/error-message.js';
import { MasterKeyRotationService } from '../services/encryption/master-key-rotation.service.js';
import { MasterKeysService } from '../services/encryption/master-keys.service.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      expandVariables: true,
      envFilePath: ['.env.local', '.env', '../../.env'],
    }),
    DatabaseModule,
  ],
  providers: [MasterKeyRotationService, MasterKeysService],
})
class RotateModule {}

const app = await NestFactory.createApplicationContext(RotateModule, {
  logger: ['warn', 'error'],
});
const rotation = app.get(MasterKeyRotationService);

const stale = await rotation.staleKeys().catch((error: unknown) => {
  console.error(errorMessage(error));
  process.exit(1);
});
for (const key of stale)
  try {
    await rotation.rewrap(key);
  } catch (error) {
    console.error(
      `The data key of ${key.repositoryId ?? key.organizationId} was not rewrapped: ${errorMessage(error)}`,
    );
  }

// Read again, so a key that an API still on the old configuration created meanwhile counts too.
const left = (await rotation.staleKeys()).length;
console.log(
  left
    ? `${left} data keys still need SECRETS_MASTER_KEY_PREVIOUS. Keep it set and run this again.`
    : `${stale.length} data keys rewrapped. SECRETS_MASTER_KEY_PREVIOUS can be removed.`,
);
await app.close();
if (left) process.exitCode = 1;
