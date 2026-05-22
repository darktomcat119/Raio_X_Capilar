import { DiagnosticAnswers } from '../lib/firestore';

export type ProfileKey =
  | 'liso_oleoso'
  | 'liso_seco'
  | 'ondulado'
  | 'cacheado'
  | 'crespo'
  | 'normal';

export function calculateProfile(answers: DiagnosticAnswers): ProfileKey {
  const { tipo, comportamento, queixa } = answers;

  if (tipo === 'crespo') return 'crespo';
  if (tipo === 'cacheado') return 'cacheado';
  if (tipo === 'ondulado') return 'ondulado';

  if (tipo === 'liso' || tipo === 'naosei') {
    if (comportamento === 'oleoso' || queixa.includes('oleosidade')) return 'liso_oleoso';
    if (comportamento === 'seco' || queixa.includes('ressecamento')) return 'liso_seco';
    if (comportamento === 'frizz' || queixa.includes('frizz')) return 'ondulado';
    return 'liso_oleoso';
  }

  return 'normal';
}
