# Let the API sleep when idle

**Why:** memory is most of the Railway bill, and `api` never slept although serverless was on. Railway sleeps a service after 5 to 10 minutes without an outbound packet.

**Found by counting an idle instance's packets:** the Redis client's keepalive (every 30 seconds) and the Redis server's (every 300 seconds). The Postgres `LISTEN` connection is silent.

**Goals:** no outbound packet from an idle API; nothing lost or stuck because it slept. **Non-goals:** faster cold starts; sleeping while a tab is open.

## Approaches

1. **Quiet the connections (chosen).** Two keepalive settings, and the timers that assumed an always-on process.
2. **Move the background work to a new Go service.** About 1,700 lines of notifications, webhook fan-out and code-owner rules written twice, and the Redis keepalive would still have kept the API awake.
3. **Close idle connections.** Works against any Redis, but every command would need a reconnect path.

## Design

- Redis client keepalive 15 minutes; Redis server `--tcp-keepalive 3600`.
- `sync-api` reconciles every 6 hours, not every 10 minutes. A missed webhook can take that long to repair.
- Upkeep runs a minute after boot, then hourly. This replaces the daily wake-up from `apps/delivery` first proposed: an API nobody used has nothing new to clean.
- A failed outbox event is retried after 4 minutes, so the retry happens before the instance can sleep.

**Proof:** a 14-minute packet count locally, k6 load tests, then the Railway dashboard after a deploy.
