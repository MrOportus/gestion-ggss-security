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

import { DEFAULT_SITE_HORARIO } from '../types';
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

export interface ProgrammedShiftDocLike {
  turno?: string | null;
  status?: string | null;
  horario?: {
    inicio?: string | null;
    termino?: string | null;
    cruzaMedianoche?: boolean;
  } | null;
}

export interface ResolvedShiftSchedule {
  inicio: string;
  termino: string;
  isNight: boolean;
  label: 'Noche' | 'Día';
  turnoProgramadoStatus: 'noche' | 'dia';
}

export interface ShiftWindowValidationResult {
  allowed: boolean;
  earliestTimeStr: string;
  reason?: string;
}

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Resuelve el horario real (inicio, término y si es nocturno) de un turno programado.
 * Prioriza `shiftDoc.horario`, y si no existe lo deriva del horario de la sucursal
 * invirtiéndolo automáticamente cuando el turno es noche (`turno === 'N'` o `status === 'noche'`).
 */
export function resolveProgrammedShiftSchedule(
  shiftDoc?: ProgrammedShiftDocLike | null,
  site?: Pick<Site, 'horario'> | null,
): ResolvedShiftSchedule {
  const turnoCode = String(shiftDoc?.turno || '').trim().toUpperCase();
  const statusCode = String(shiftDoc?.status || '').trim().toLowerCase();

  const explicitInicio =
    typeof shiftDoc?.horario?.inicio === 'string' && HHMM_RE.test(shiftDoc.horario.inicio.trim())
      ? shiftDoc.horario.inicio.trim()
      : null;
  const explicitTermino =
    typeof shiftDoc?.horario?.termino === 'string' && HHMM_RE.test(shiftDoc.horario.termino.trim())
      ? shiftDoc.horario.termino.trim()
      : null;

  const crossesMidnight =
    shiftDoc?.horario?.cruzaMedianoche === true ||
    (!!explicitInicio && !!explicitTermino && explicitTermino < explicitInicio);

  const isNight = turnoCode === 'N' || statusCode === 'noche' || crossesMidnight;

  const siteInicio =
    typeof site?.horario?.inicio === 'string' && HHMM_RE.test(site.horario.inicio.trim())
      ? site.horario.inicio.trim()
      : DEFAULT_SITE_HORARIO.inicio;
  const siteTermino =
    typeof site?.horario?.termino === 'string' && HHMM_RE.test(site.horario.termino.trim())
      ? site.horario.termino.trim()
      : DEFAULT_SITE_HORARIO.termino;

  const inicio = explicitInicio || (isNight ? siteTermino : siteInicio);
  const termino = explicitTermino || (isNight ? siteInicio : siteTermino);

  return {
    inicio,
    termino,
    isNight,
    label: isNight ? 'Noche' : 'Día',
    turnoProgramadoStatus: isNight ? 'noche' : 'dia',
  };
}

/**
 * Valida que el guardia no inicie un turno con demasiada anticipación respecto a su
 * hora de inicio programada (por defecto permite ingresar hasta 2 horas antes).
 * Evita que un turno Noche (ej. 20:00–08:00) se abra por error a las 07:50 AM al salir
 * del turno anterior o al usar una sesión dejada abierta en un teléfono compartido.
 */
export function validateShiftCheckInWindow(
  dateStr: string,
  schedule: ResolvedShiftSchedule,
  now: Date = new Date(),
  earlyMarginMinutes: number = 120,
  workerName?: string,
): ShiftWindowValidationResult {
  const dateParts = dateStr.split('-').map(Number);
  const timeParts = schedule.inicio.split(':').map(Number);

  if (
    dateParts.length !== 3 ||
    timeParts.length !== 2 ||
    dateParts.some(Number.isNaN) ||
    timeParts.some(Number.isNaN)
  ) {
    return { allowed: true, earliestTimeStr: schedule.inicio };
  }

  const [year, month, day] = dateParts;
  const [startH, startM] = timeParts;

  const scheduledStart = new Date(year, month - 1, day, startH, startM, 0, 0);
  const earliestAllowed = new Date(scheduledStart.getTime() - earlyMarginMinutes * 60 * 1000);
  const earliestTimeStr = `${String(earliestAllowed.getHours()).padStart(2, '0')}:${String(
    earliestAllowed.getMinutes(),
  ).padStart(2, '0')}`;

  if (now.getTime() < earliestAllowed.getTime()) {
    const accountLine = workerName ? `Cuenta activa: ${workerName}.\n` : '';
    return {
      allowed: false,
      earliestTimeStr,
      reason:
        `${accountLine}Tu turno programado de hoy es ${schedule.label} (${schedule.inicio} a ${schedule.termino}).\n` +
        `El ingreso se habilita desde las ${earliestTimeStr} hrs.\n\n` +
        `Si eres otro guardia, cierra sesión e ingresa con tu cuenta.`,
    };
  }

  return { allowed: true, earliestTimeStr };
}
