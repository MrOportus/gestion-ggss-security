/**
 * activeShiftResolver.ts
 *
 * Fuente única de verdad en el cliente para determinar:
 *  1) Si un guardia tiene un turno realmente activo (`resolveActiveShiftLog`),
 *     descartando turnos "fantasma / zombi" (ej. check_in con `estado: 'ABIERTO'`
 *     que ya tiene `status: 'completed'` o un `check_out` posterior).
 *  2) Cuál es la sucursal operativa del guardia (`resolveWorkerActiveSite`),
 *     usada de forma idéntica por WorkerAttendance, IncidenciasPage (Novedades)
 *     y RoundsControl (Rondas) para evitar discrepancias entre módulos.
 */

import type { AttendanceLog, Employee, Site } from '../types';

function toValidMs(ts?: string | null): number {
  if (!ts) return NaN;
  const ms = Date.parse(ts);
  return Number.isNaN(ms) ? NaN : ms;
}

function isValidSiteId(siteId: unknown): boolean {
  if (siteId === null || siteId === undefined) return false;
  const str = String(siteId).trim();
  return str !== '' && str !== '0' && str !== 'sin_sucursal';
}

/**
 * Resuelve el `check_in` realmente activo de un trabajador.
 *
 * Reglas anti-turnos fantasma:
 * - Un `check_in` con `estado === 'CERRADO'` o `status === 'completed'` NUNCA está activo.
 * - Un `check_in` que ya fue cerrado por un `check_out` posterior (por `parentCheckInId`,
 *   o cualquier `check_out` del mismo trabajador con `timestamp >= checkIn.timestamp`)
 *   NUNCA está activo.
 * - Acepta tanto `estado === 'ABIERTO'` (marcaje móvil) como `status === 'active'`
 *   (Asistencia Manual → Turno Activo desde Gestión de Turnos).
 * - Si hubiera más de un `check_in` abierto, prioriza siempre el más reciente.
 */
export function resolveActiveShiftLog(
  attendanceLogs: AttendanceLog[],
  employeeId?: string | null,
): AttendanceLog | undefined {
  if (!employeeId || !Array.isArray(attendanceLogs) || attendanceLogs.length === 0) {
    return undefined;
  }

  const empLogs = attendanceLogs
    .filter((l) => l.employeeId === employeeId)
    .sort((a, b) => (toValidMs(b.timestamp) || 0) - (toValidMs(a.timestamp) || 0));

  if (empLogs.length === 0) return undefined;

  const checkOuts = empLogs.filter((l) => l.type === 'check_out');
  const closedByParentId = new Set<string>();
  let latestCheckOutMs = -Infinity;

  for (const co of checkOuts) {
    const parentId = (co as any).parentCheckInId || (co as any).closedByAttendanceId;
    if (typeof parentId === 'string' && parentId) {
      closedByParentId.add(parentId);
    }
    const coMs = toValidMs(co.timestamp);
    if (!Number.isNaN(coMs) && coMs > latestCheckOutMs) {
      latestCheckOutMs = coMs;
    }
  }

  for (const log of empLogs) {
    if (log.type !== 'check_in') continue;

    // 1. Si cualquiera de los dos flags indica cierre, descartar (inmune a turnos zombi)
    if (log.estado === 'CERRADO' || log.status === 'completed') {
      continue;
    }

    // 2. Si existe un check_out que apunta explícitamente a este check_in, descartar
    if (closedByParentId.has(log.id)) {
      continue;
    }

    // 3. Si existe un check_out del mismo trabajador con timestamp posterior o igual, descartar
    const ciMs = toValidMs(log.timestamp);
    if (!Number.isNaN(ciMs) && latestCheckOutMs >= ciMs) {
      continue;
    }

    // 4. Confirmar que el check_in está realmente abierto (app móvil o turno activo manual)
    if (log.estado === 'ABIERTO' || log.status === 'active' || (!log.estado && !log.status)) {
      return log;
    }
  }

  return undefined;
}

/**
 * Resuelve la sucursal operativa del guardia con prioridad única para todos los módulos
 * (Panel de Asistencia, Libro de Novedades y Control de Rondas):
 *  1. `activeLog.siteId` (sucursal del turno activo — móvil o manual)
 *  2. `assignedSiteId` (sucursal programada del día en `programacion`)
 *  3. `employee.currentSiteId` (sucursal del perfil del colaborador)
 */
export function resolveWorkerActiveSite(
  sites: Site[],
  activeLog?: Pick<AttendanceLog, 'siteId' | 'siteName'> | null,
  employee?: Pick<Employee, 'currentSiteId'> | null,
  assignedSiteId?: string | number | null,
): Site | undefined {
  const candidates = [activeLog?.siteId, assignedSiteId, employee?.currentSiteId];

  for (const candidate of candidates) {
    if (!isValidSiteId(candidate)) continue;
    const found = sites.find((s) => String(s.id) === String(candidate));
    if (found) return found;
  }

  // Fallback offline/catálogo parcial: si el turno activo ya trae siteId y siteName válidos
  if (activeLog && isValidSiteId(activeLog.siteId)) {
    const numericId = Number(activeLog.siteId);
    return {
      id: Number.isNaN(numericId) ? (activeLog.siteId as any) : numericId,
      name: activeLog.siteName || 'Sucursal Activa',
      address: '',
      active: true,
    } as Site;
  }

  return undefined;
}
