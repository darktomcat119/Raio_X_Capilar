import * as functions from 'firebase-functions';

export const ptErrors = {
  unauthenticated: 'Voce precisa estar logado para continuar.',
  invalidArgument: 'Dados invalidos. Verifique suas respostas.',
  notFound: 'Perfil de usuario nao encontrado.',
  permissionDenied: 'Seu plano nao permite realizar diagnosticos no momento.',
  failedPrecondition: 'Voce nao tem creditos disponiveis.',
} as const;

export function httpsError(
  code: functions.https.FunctionsErrorCode,
  message: string
): functions.https.HttpsError {
  return new functions.https.HttpsError(code, message);
}
