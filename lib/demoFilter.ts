/**
 * demoFilter.ts
 *
 * Exclusión de datos de prueba ("demo") en las vistas administrativas.
 *
 * Todas las pruebas operacionales se realizan en la instalación "Condominio demo 1"
 * y con usuarios de prueba cuyo nombre contiene la palabra "demo" (ej. "DEMO FIRMA").
 * Por defecto, las vistas de Administración ocultan estos registros; el check
 * "Incluir demo" permite volver a mostrarlos.
 *
 * Solo filtra en cliente (no modifica ni elimina datos en Firestore).
 */
import { normalizeText } from './textUtils';

/** Coincide con la palabra completa "demo" (ignora mayúsculas y acentos). */
const DEMO_WORD_PATTERN = /(^|[^a-z0-9])demo([^a-z0-9]|$)/;

export const isDemoText = (value: unknown): boolean => {
  if (value === null || value === undefined) return false;
  const text = normalizeText(String(value));
  return text !== '' && DEMO_WORD_PATTERN.test(text);
};

export interface DemoContext {
  demoSiteIds: Set<string>;
  demoEmployeeIds: Set<string>;
}

interface DemoSiteLike {
  id: string | number;
  name?: string;
}

interface DemoEmployeeLike {
  id: string;
  firstName?: string;
  lastNamePaterno?: string;
  lastNameMaterno?: string;
  email?: string;
}

export const isDemoSite = (site: DemoSiteLike | null | undefined): boolean =>
  Boolean(site && isDemoText(site.name));

export const isDemoEmployee = (emp: DemoEmployeeLike | null | undefined): boolean => {
  if (!emp) return false;
  const fullName = `${emp.firstName || ''} ${emp.lastNamePaterno || ''} ${emp.lastNameMaterno || ''}`;
  return isDemoText(fullName) || isDemoText(emp.email);
};

export function buildDemoContext(
  sites: DemoSiteLike[] = [],
  employees: DemoEmployeeLike[] = [],
): DemoContext {
  const demoSiteIds = new Set<string>();
  sites.forEach((s) => {
    if (isDemoSite(s)) demoSiteIds.add(String(s.id).trim());
  });
  const demoEmployeeIds = new Set<string>();
  employees.forEach((e) => {
    if (isDemoEmployee(e)) demoEmployeeIds.add(String(e.id));
  });
  return { demoSiteIds, demoEmployeeIds };
}

export interface DemoRecordRef {
  siteId?: unknown;
  siteName?: unknown;
  /** UIDs del autor / reportante del registro (guardia, supervisor). */
  personIds?: unknown[];
  /** Nombres del autor / reportante del registro. */
  personNames?: unknown[];
}

/** Indica si un registro pertenece a la instalación demo o fue reportado por un usuario demo. */
export function isDemoRecord(ref: DemoRecordRef, ctx: DemoContext): boolean {
  const siteId = ref.siteId === null || ref.siteId === undefined ? '' : String(ref.siteId).trim();
  if (siteId && ctx.demoSiteIds.has(siteId)) return true;
  if (isDemoText(ref.siteName)) return true;
  if ((ref.personIds || []).some((id) => id !== null && id !== undefined && ctx.demoEmployeeIds.has(String(id)))) {
    return true;
  }
  return (ref.personNames || []).some((name) => isDemoText(name));
}
