/**
 * lib/documentDownloadService.ts
 *
 * Utilidades para:
 *  1) Preservar el nombre exacto del archivo original al descargar documentos firmados
 *     con sufijo " Firmado.pdf".
 *  2) Resolver la sucursal/instalación de cada documento (con compatibilidad hacia atrás
 *     para documentos históricos que no guardaban siteId).
 *  3) Descargar un documento firmado individualmente (vía Blob para respetar el nombre)
 *     o en paquete .ZIP (con subcarpetas automáticas por tipo de documento usando PizZip).
 */

import PizZip from 'pizzip';
import type { DigitalDocument, Employee, Site } from '../types';
import type { Contrato } from '../types/phase1';
import { sortContractsByPriority } from './phase3/contractPriority';

const INVALID_FILENAME_CHARS_RE = /[\\/:*?"<>|\u0000-\u001f]+/g;

/**
 * Limpia caracteres no válidos en nombres de archivo/carpeta (Windows/macOS/ZIP)
 * conservando espacios, tildes y guiones para legibilidad directa.
 */
export function sanitizeFileNameSegment(raw: string, fallback = 'Documento'): string {
  const cleaned = String(raw || '')
    .replace(INVALID_FILENAME_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/g, '')
    .trim();
  return cleaned || fallback;
}

/**
 * Construye el nombre final de descarga de un documento firmado preservando el nombre original:
 *   "Liquidacion Noviembre Juan Perez.pdf" -> "Liquidacion Noviembre Juan Perez Firmado.pdf"
 * Evita duplicar el sufijo "Firmado" si el archivo base ya termina con esa palabra.
 */
export function buildSignedFileName(
  doc: Pick<DigitalDocument, 'originalFileName' | 'title'>,
): string {
  const rawBase = (doc.originalFileName || doc.title || 'Documento').trim();
  const withoutPdf = rawBase.replace(/\.pdf$/i, '').trim();
  const safeBase = sanitizeFileNameSegment(withoutPdf, 'Documento');

  if (/\bfirmado$/i.test(safeBase)) {
    return `${safeBase}.pdf`;
  }
  return `${safeBase} Firmado.pdf`;
}

/**
 * Genera una ruta única dentro de un ZIP evitando sobrescribir archivos con el mismo nombre.
 */
export function buildUniqueZipEntryPath(
  folder: string | null,
  fileName: string,
  usedPaths: Set<string>,
): string {
  const safeFolder = folder ? sanitizeFileNameSegment(folder, 'Documentos') : null;
  const dotIdx = fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';

  let counter = 1;
  while (true) {
    const candidateName = counter === 1 ? `${base}${ext}` : `${base} (${counter})${ext}`;
    const fullPath = safeFolder ? `${safeFolder}/${candidateName}` : candidateName;
    const key = fullPath.toLowerCase();
    if (!usedPaths.has(key)) {
      usedPaths.add(key);
      return fullPath;
    }
    counter++;
  }
}

export interface ResolvedDocumentSite {
  siteId: string;
  siteName: string;
}

function isValidSiteId(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  const s = String(val).trim();
  return s !== '' && s !== '0' && s !== 'sin_sucursal';
}

/**
 * Resuelve la sucursal/instalación asociada a un documento digital:
 *  1. `doc.siteId` (guardado al subir desde la carga masiva o individual)
 *  2. `employee.currentSiteId` (ficha actual del colaborador — respaldo histórico)
 *  3. Contrato vigente/más reciente del colaborador (`contratos`)
 *  4. Fallback: "Sin Sucursal Asignada"
 */
export function resolveDocumentSite(
  doc: Pick<DigitalDocument, 'assignedTo' | 'siteId' | 'siteName'>,
  employees: Pick<Employee, 'id' | 'currentSiteId'>[],
  sites: Pick<Site, 'id' | 'name'>[],
  contratos?: Array<
    Pick<Contrato, 'colaboradorId' | 'sucursalId' | 'estado'> &
      Partial<Pick<Contrato, 'tipo' | 'fechaInicio' | 'fechaTermino' | 'creadoEn'>>
  >,
): ResolvedDocumentSite {
  const lookupSite = (rawId: unknown, fallbackName?: string): ResolvedDocumentSite | null => {
    if (!isValidSiteId(rawId)) return null;
    const idStr = String(rawId).trim();
    const matched = sites.find((s) => String(s.id) === idStr);
    return {
      siteId: idStr,
      siteName: matched?.name || fallbackName || `Sucursal ${idStr}`,
    };
  };

  // 1. Sucursal registrada directamente en el documento
  const fromDoc = lookupSite(doc.siteId, doc.siteName);
  if (fromDoc) return fromDoc;

  // 2. Sucursal actual en la ficha del trabajador
  const emp = employees.find((e) => e.id === doc.assignedTo);
  const fromEmp = lookupSite(emp?.currentSiteId);
  if (fromEmp) return fromEmp;

  // 3. Respaldo en contratos vigentes/recientes del trabajador (prioriza principal sobre Part-Time)
  if (contratos && contratos.length > 0) {
    const empContracts = contratos.filter(
      (c) =>
        c.colaboradorId === doc.assignedTo &&
        c.estado !== 'anulado' &&
        isValidSiteId(c.sucursalId),
    );
    const activeContract = sortContractsByPriority(empContracts)[0];
    const fromContract = lookupSite(activeContract?.sucursalId);
    if (fromContract) return fromContract;
  }

  return {
    siteId: 'sin_sucursal',
    siteName: doc.siteName || 'Sin Sucursal Asignada',
  };
}

/**
 * Construye un nombre limpio para el archivo .ZIP de descarga grupal.
 */
export function buildZipArchiveFileName(parts: Array<string | undefined | null>): string {
  const safeParts = parts
    .map((p) => (p ? sanitizeFileNameSegment(p, '') : ''))
    .filter(Boolean);
  const base = safeParts.length > 0 ? safeParts.join(' - ') : 'Documentos Firmados';
  return `${base}.zip`;
}

/**
 * Dispara la descarga de un Blob en el navegador con nombre exacto.
 */
function triggerBlobDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
}

/**
 * Descarga un documento firmado individual conservando exactamente "<NombreOriginal> Firmado.pdf".
 * Si el fetch fallara por red/CORS excepcional, abre la URL firmada como respaldo para no bloquear.
 */
export async function downloadSingleSignedDocument(
  doc: DigitalDocument,
): Promise<{ fileName: string; usedFallbackOpen: boolean }> {
  if (!doc.signedUrl) {
    throw new Error('El documento no tiene archivo firmado disponible.');
  }

  const fileName = buildSignedFileName(doc);

  try {
    const response = await fetch(doc.signedUrl);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const blob = await response.blob();
    const pdfBlob =
      blob.type === 'application/pdf'
        ? blob
        : new Blob([blob], { type: 'application/pdf' });
    triggerBlobDownload(pdfBlob, fileName);
    return { fileName, usedFallbackOpen: false };
  } catch (err) {
    console.warn('[documentDownloadService] Fallback abriendo URL directa:', err);
    window.open(doc.signedUrl, '_blank', 'noopener,noreferrer');
    return { fileName, usedFallbackOpen: true };
  }
}

export interface BatchZipDownloadOptions {
  zipFileName: string;
  /** Si es true, crea subcarpetas internas por tipo de documento (ej. "Liquidación de Sueldo/"). */
  groupByTypeSubfolders: boolean;
  onProgress?: (completed: number, total: number) => void;
}

export interface BatchZipDownloadResult {
  downloadedIds: string[];
  failedDocs: Array<{ doc: DigitalDocument; error: string }>;
  zipFileName: string;
}

/**
 * Descarga un conjunto de documentos firmados en un único archivo .ZIP generado en cliente.
 * Utiliza concurrencia controlada (4 descargas simultáneas) y preserva cada archivo como
 * "<NombreOriginal> Firmado.pdf".
 */
export async function downloadSignedDocumentsZip(
  docs: DigitalDocument[],
  options: BatchZipDownloadOptions,
): Promise<BatchZipDownloadResult> {
  const signedDocs = docs.filter((d) => d.status === 'signed' && !!d.signedUrl);
  if (signedDocs.length === 0) {
    return { downloadedIds: [], failedDocs: [], zipFileName: options.zipFileName };
  }

  const zip = new PizZip();
  const usedPaths = new Set<string>();
  const downloadedIds: string[] = [];
  const failedDocs: Array<{ doc: DigitalDocument; error: string }> = [];

  let completed = 0;
  const total = signedDocs.length;
  const CONCURRENCY = 4;
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < signedDocs.length) {
      const idx = nextIndex++;
      const doc = signedDocs[idx];
      try {
        const res = await fetch(doc.signedUrl!);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const arrayBuffer = await res.arrayBuffer();
        const fileName = buildSignedFileName(doc);
        const folder = options.groupByTypeSubfolders ? doc.type || 'Otros' : null;
        const entryPath = buildUniqueZipEntryPath(folder, fileName, usedPaths);
        zip.file(entryPath, arrayBuffer, { binary: true });
        downloadedIds.push(doc.id);
      } catch (err: any) {
        failedDocs.push({ doc, error: err?.message || 'Error al descargar archivo' });
      } finally {
        completed++;
        options.onProgress?.(completed, total);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, signedDocs.length) }, () => worker()),
  );

  if (downloadedIds.length > 0) {
    const zipBlob = zip.generate({
      type: 'blob',
      mimeType: 'application/zip',
      compression: 'DEFLATE',
    });
    const finalZipName = options.zipFileName.toLowerCase().endsWith('.zip')
      ? options.zipFileName
      : `${options.zipFileName}.zip`;
    triggerBlobDownload(zipBlob, finalZipName);
  }

  return {
    downloadedIds,
    failedDocs,
    zipFileName: options.zipFileName,
  };
}
