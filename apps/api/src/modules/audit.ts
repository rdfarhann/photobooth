import { schema, type Transaction } from '@photobooth/db';
import { v7 as uuidv7 } from 'uuid';
import type { Identity } from '../http/identity';

export async function audit(
  tx: Transaction,
  orgId: string,
  actor: Identity | { type: 'guest' },
  action: string,
  targetId: string,
): Promise<void> {
  const actorId = 'userId' in actor ? actor.userId : 'boothId' in actor ? actor.boothId : null;
  await tx
    .insert(schema.auditLogs)
    .values({ id: uuidv7(), orgId, actorType: actor.type, actorId, action, targetId });
}
