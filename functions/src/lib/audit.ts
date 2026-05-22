import * as admin from 'firebase-admin';
import { db, COLLECTIONS, AuditAction } from './firestore';

export async function logAudit(
  action: AuditAction,
  uid: string,
  details: Record<string, unknown>
): Promise<void> {
  await db.collection(COLLECTIONS.auditLogs).add({
    action,
    uid,
    details,
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
  });
}
