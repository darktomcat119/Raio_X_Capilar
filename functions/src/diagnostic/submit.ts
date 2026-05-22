import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';
import { db, COLLECTIONS, DiagnosticAnswers, UserDoc } from '../lib/firestore';
import { logAudit } from '../lib/audit';
import { httpsError, ptErrors } from '../lib/errors';
import { calculateProfile } from './calculateProfile';

const REGION = 'southamerica-east1';

const VALID_TIPO = ['liso', 'ondulado', 'cacheado', 'crespo', 'naosei'] as const;
const VALID_COMPORTAMENTO = ['oleoso', 'seco', 'frizz', 'normal'] as const;
const VALID_QUEIXA = ['oleosidade', 'ressecamento', 'frizz', 'queda', 'definicao'] as const;
const VALID_FREQ = ['diario', 'dois', 'duas', 'semanal'] as const;
const VALID_ROTINA = ['nenhum', 'eventual', 'basica', 'nao_funciona'] as const;

function isValidTipo(v: unknown): v is (typeof VALID_TIPO)[number] {
  return VALID_TIPO.includes(v as (typeof VALID_TIPO)[number]);
}
function isValidComportamento(v: unknown): v is (typeof VALID_COMPORTAMENTO)[number] {
  return VALID_COMPORTAMENTO.includes(v as (typeof VALID_COMPORTAMENTO)[number]);
}
function isValidFreq(v: unknown): v is (typeof VALID_FREQ)[number] {
  return VALID_FREQ.includes(v as (typeof VALID_FREQ)[number]);
}
function isValidRotina(v: unknown): v is (typeof VALID_ROTINA)[number] {
  return VALID_ROTINA.includes(v as (typeof VALID_ROTINA)[number]);
}
function isValidQueixa(v: unknown): v is string[] {
  if (!Array.isArray(v)) return false;
  return v.every((item) => VALID_QUEIXA.includes(item as (typeof VALID_QUEIXA)[number]));
}

interface SubmitInput {
  answers: {
    tipo: unknown;
    comportamento: unknown;
    queixa: unknown;
    freq: unknown;
    rotina: unknown;
  };
  clientName?: unknown;
  professionalNotes?: unknown;
}

export const submitDiagnostic = functions
  .region(REGION)
  .https.onCall(async (data: SubmitInput, context) => {
    if (!context.auth?.uid) {
      throw httpsError('unauthenticated', ptErrors.unauthenticated);
    }
    const uid = context.auth.uid;

    const { answers } = data;
    if (!answers || typeof answers !== 'object') {
      throw httpsError('invalid-argument', ptErrors.invalidArgument);
    }

    if (!isValidTipo(answers.tipo)) throw httpsError('invalid-argument', ptErrors.invalidArgument);
    if (!isValidComportamento(answers.comportamento)) throw httpsError('invalid-argument', ptErrors.invalidArgument);
    if (!isValidQueixa(answers.queixa)) throw httpsError('invalid-argument', ptErrors.invalidArgument);
    if (!isValidFreq(answers.freq)) throw httpsError('invalid-argument', ptErrors.invalidArgument);
    if (!isValidRotina(answers.rotina)) throw httpsError('invalid-argument', ptErrors.invalidArgument);

    const validAnswers: DiagnosticAnswers = {
      tipo: answers.tipo,
      comportamento: answers.comportamento,
      queixa: answers.queixa as string[],
      freq: answers.freq,
      rotina: answers.rotina,
    };

    const userRef = db.collection(COLLECTIONS.users).doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      throw httpsError('not-found', ptErrors.notFound);
    }

    const user = userSnap.data() as UserDoc;
    const plan = user.plan;
    const now = admin.firestore.Timestamp.now();

    if (plan === null || plan === undefined) {
      throw httpsError('permission-denied', ptErrors.permissionDenied);
    }

    if (plan === 'b2c') {
      if ((user.credits ?? 0) <= 0) {
        throw httpsError('failed-precondition', ptErrors.failedPrecondition);
      }
      await db.runTransaction(async (tx) => {
        const fresh = await tx.get(userRef);
        const credits = fresh.data()?.credits ?? 0;
        if (credits <= 0) throw httpsError('failed-precondition', ptErrors.failedPrecondition);
        tx.update(userRef, {
          credits: credits - 1,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });
    } else if (plan === 'loja' || plan === 'salao') {
      const activeUntil = user.planActiveUntil;
      const graceUntil = user.gracePeriodUntil;
      const hasActive = activeUntil && activeUntil.toMillis() > now.toMillis();
      const hasGrace = graceUntil && graceUntil.toMillis() > now.toMillis();
      if (!hasActive && !hasGrace) {
        throw httpsError('permission-denied', ptErrors.permissionDenied);
      }
    } else if (plan !== 'admin') {
      throw httpsError('permission-denied', ptErrors.permissionDenied);
    }

    const profileKey = calculateProfile(validAnswers);

    const docData: Record<string, unknown> = {
      uid,
      email: user.email,
      plan,
      profileKey,
      answers: validAnswers,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    if (plan === 'loja' && typeof data.clientName === 'string' && data.clientName.trim()) {
      docData.clientName = data.clientName.trim();
    }
    if (plan === 'salao' && typeof data.professionalNotes === 'string' && data.professionalNotes.trim()) {
      docData.professionalNotes = data.professionalNotes.trim();
    }

    await db.collection(COLLECTIONS.diagnostics).add(docData);

    const auditAction = plan === 'b2c' ? 'credit_consumed' : 'diagnostic_created';
    await logAudit(auditAction, uid, { profileKey, plan });

    functions.logger.info('diagnostic submitted', { uid, profileKey, plan });

    return { profileKey, success: true };
  });
