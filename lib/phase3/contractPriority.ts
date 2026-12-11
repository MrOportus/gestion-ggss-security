import type { Contrato } from '../../types/phase1';

/**
 * Identifica si una modalidad contractual corresponde a un contrato Part-Time (cobertura / tiempo parcial).
 */
export function isPartTimeContractType(tipo?: string): boolean {
  const lower = (tipo || '').toLowerCase().trim();
  return (
    lower.includes('part-time') ||
    lower.includes('part time') ||
    lower.includes('partime') ||
    lower.includes('tiempo parcial')
  );
}

/**
 * Peso jerárquico de la modalidad contractual para determinar el contrato principal en RRHH:
 * Indefinido / Obra y Faena (3) > Plazo Fijo y otros principales (2) > Part-Time (1).
 */
export function getContractTypePriority(tipo?: string): number {
  if (isPartTimeContractType(tipo)) return 1;
  const lower = (tipo || '').toLowerCase().trim();
  if (lower.includes('indefinido') || lower.includes('obra') || lower.includes('faena')) {
    return 3;
  }
  return 2;
}

/**
 * Indica si un colaborador posee actualmente un contrato principal vigente (o pendiente de firma)
 * distinto de Part-Time (Indefinido, Obra y Faena o Plazo Fijo).
 */
export function hasActivePrimaryContract(
  contratos: Array<Pick<Contrato, 'id' | 'colaboradorId' | 'tipo' | 'estado' | 'fechaTermino'>>,
  colaboradorId: string,
  referenceDate?: string,
  excludeContractId?: string
): boolean {
  const today = referenceDate || new Date().toISOString().split('T')[0];
  return (contratos || []).some(c => {
    if (c.colaboradorId !== colaboradorId) return false;
    if (excludeContractId && c.id === excludeContractId) return false;
    if (isPartTimeContractType(c.tipo)) return false;
    if (c.estado === 'vigente') {
      return !c.fechaTermino || c.fechaTermino >= today;
    }
    return c.estado === 'pendiente_firma';
  });
}

/**
 * Determina si un contrato existente activo debe ser reemplazado (pasado a 'renovado')
 * al registrar/emitir un nuevo contrato:
 * - Crear un Part-Time NUNCA reemplaza un contrato principal (Indefinido, Obra y Faena o Plazo Fijo).
 * - Crear un Part-Time solo reemplaza otro Part-Time previo de la misma sucursal.
 * - Crear un contrato principal reemplaza otros contratos principales previos y, si existía
 *   un Part-Time en la misma sucursal, también lo reemplaza (sin afectar Part-Time de otras sucursales).
 */
export function shouldSupersedeContract(
  existing: Pick<Contrato, 'estado' | 'tipo' | 'sucursalId'>,
  incoming: { tipo?: string; sucursalId?: string }
): boolean {
  if (existing.estado !== 'vigente' && existing.estado !== 'pendiente_firma') {
    return false;
  }

  const existingIsPartTime = isPartTimeContractType(existing.tipo);
  const incomingIsPartTime = isPartTimeContractType(incoming.tipo);
  const sameSite =
    String(existing.sucursalId || '0') === String(incoming.sucursalId || '0');

  if (incomingIsPartTime) {
    if (!existingIsPartTime) {
      return false;
    }
    return sameSite;
  }

  // Contrato entrante principal (Indefinido / Obra y Faena / Plazo Fijo)
  if (!existingIsPartTime) {
    return true;
  }
  return sameSite;
}

/**
 * Ordena una lista de contratos según prioridad para RRHH, Dashboard, Ficha y Documentos:
 * 1. Contrato principal vigente no vencido (Indefinido / Obra y Faena > Plazo Fijo)
 * 2. Contrato principal pendiente de firma
 * 3. Contrato Part-Time vigente no vencido
 * 4. Contrato Part-Time pendiente de firma
 * 5. Históricos no renovados (desvinculado, finiquitado, vencido, vigente caducado)
 * 6. Renovados / Borradores
 */
export function sortContractsByPriority<
  T extends Pick<Contrato, 'estado'> &
    Partial<Pick<Contrato, 'tipo' | 'fechaInicio' | 'fechaTermino' | 'creadoEn'>>
>(contratos: T[], referenceDate?: string): T[] {
  const today = referenceDate || new Date().toISOString().split('T')[0];

  const getStatusPriority = (c: T): number => {
    const isPartTime = isPartTimeContractType(c.tipo);
    const isActiveVigente = c.estado === 'vigente' && (!c.fechaTermino || c.fechaTermino >= today);
    if (isActiveVigente) return isPartTime ? 3 : 5;
    if (c.estado === 'pendiente_firma') return isPartTime ? 2 : 4;
    if (c.estado !== 'renovado' && c.estado !== 'borrador') return 1;
    return 0;
  };

  return [...contratos].sort((a, b) => {
    const aPrio = getStatusPriority(a);
    const bPrio = getStatusPriority(b);
    if (aPrio !== bPrio) return bPrio - aPrio;

    const aTypePrio = getContractTypePriority(a.tipo);
    const bTypePrio = getContractTypePriority(b.tipo);
    if (aTypePrio !== bTypePrio) return bTypePrio - aTypePrio;

    const aTerm = a.fechaTermino || '9999-99-99';
    const bTerm = b.fechaTermino || '9999-99-99';
    if (aTerm !== bTerm) return bTerm.localeCompare(aTerm);

    const aIni = a.fechaInicio || '';
    const bIni = b.fechaInicio || '';
    if (aIni !== bIni) return bIni.localeCompare(aIni);

    return (b.creadoEn || '').localeCompare(a.creadoEn || '');
  });
}

/**
 * Selecciona el contrato principal aplicable de una lista de contratos (ignorando anulados).
 */
export function pickPrimaryContract<
  T extends Pick<Contrato, 'estado'> &
    Partial<Pick<Contrato, 'tipo' | 'fechaInicio' | 'fechaTermino' | 'creadoEn'>>
>(contratos: T[], referenceDate?: string): T | null {
  if (!contratos || contratos.length === 0) return null;
  const valid = contratos.filter(c => c.estado !== 'anulado');
  if (valid.length === 0) return null;
  return sortContractsByPriority(valid, referenceDate)[0] || null;
}
