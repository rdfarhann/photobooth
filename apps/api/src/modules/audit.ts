import { schema, type Transaction } from '@photobooth/db';
import { v7 as uuidv7 } from 'uuid';
import type { Actor } from '../http/identity';

export async function audit(
  tx: Transaction,
  orgId: string,
  actor: Actor,
  action: string,
  targetId: string,
  note?: string,
): Promise<void> {
  const actorId = 'userId' in actor ? actor.userId : 'boothId' in actor ? actor.boothId : null;
  await tx
    .insert(schema.auditLogs)
    .values({ id: uuidv7(), orgId, actorType: actor.type, actorId, action, targetId, note });
}
