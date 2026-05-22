import * as admin from 'firebase-admin';

if (!admin.apps.length) {
  admin.initializeApp();
}

export const db = admin.firestore();
export const auth = admin.auth();

export const COLLECTIONS = {
  users: 'users',
  plans: 'plans',
  diagnostics: 'diagnostics',
  webhookEvents: 'webhook_events',
  auditLogs: 'audit_logs',
} as const;

export type PlanKey = 'b2c' | 'salao' | 'loja';
export type UserPlan = PlanKey | 'admin' | null;

export interface PlanDoc {
  productId: string;
  planKey: PlanKey;
  name: string;
  type: 'one_time' | 'subscription';
  creditsGranted: number | null;
}

export interface UserDoc {
  email: string;
  plan: UserPlan;
  credits: number;
  planActiveUntil: admin.firestore.Timestamp | null;
  gracePeriodUntil: admin.firestore.Timestamp | null;
  subscriptionCanceled: boolean;
  createdAt: admin.firestore.Timestamp;
  updatedAt: admin.firestore.Timestamp;
  lastLogin: admin.firestore.Timestamp;
}

export interface DiagnosticAnswers {
  tipo: string;
  comportamento: string;
  queixa: string[];
  freq: string;
  rotina: string;
}

export type AuditAction =
  | 'plan_activated'
  | 'plan_canceled'
  | 'plan_expired'
  | 'credit_consumed'
  | 'refund_processed'
  | 'webhook_invalid'
  | 'overdue_grace_started'
  | 'admin_set'
  | 'diagnostic_created';

export const serverTimestamp = (): admin.firestore.FieldValue =>
  admin.firestore.FieldValue.serverTimestamp();
