/**
 * components/documents/SiteDocumentsBrowser.tsx
 *
 * Vista administrativa "Por Sucursal / Instalación" para Firma de Documentos:
 *  - Agrupa documentos por Sucursal -> Tipo de Documento (separando Liquidaciones, Anexos, etc.)
 *  - Filtros combinables: Sucursal, Tipo de documento, Período (Últimos 30 días / Mes / Todos)
 *    y Estado de descarga (Todos / Solo nuevos firmados / Ya descargados)
 *  - Descarga individual (<NombreOriginal> Firmado.pdf) o en paquete .ZIP
 *    (con subcarpetas automáticas cuando incluye más de un tipo)
 *  - Control de "Nuevo firmado" vs "Descargado" para bajar solo los nuevos en días posteriores
 */

import React, { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileArchive,
  FileText,
  Filter,
  FolderOpen,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { DigitalDocument, Employee, Site } from '../../types';
import type { Contrato } from '../../types/phase1';
import {
  buildSignedFileName,
  buildZipArchiveFileName,
  downloadSignedDocumentsZip,
  downloadSingleSignedDocument,
  resolveDocumentSite,
} from '../../lib/documentDownloadService';

interface SiteDocumentsBrowserProps {
  documents: DigitalDocument[];
  employees: Employee[];
  sites: Site[];
  contratos: Contrato[];
  activeTab: 'pending' | 'signed' | 'all' | 'corporate' | 'templates';
  onMarkDownloaded: (docIds: string[]) => Promise<void>;
  onDeleteDoc: (doc: DigitalDocument) => void;
  showNotification: (msg: string, type: 'success' | 'error' | 'info' | 'warning') => void;
}

interface EnrichedDoc {
  doc: DigitalDocument;
  siteId: string;
  siteName: string;
  employeeName: string;
  employeeRut: string;
  signedFileName: string;
  monthKey: string; // YYYY-MM
  isSigned: boolean;
  isDownloaded: boolean;
  isNewSigned: boolean;
}

interface TypeGroup {
  typeName: string;
  items: EnrichedDoc[];
  signedItems: EnrichedDoc[];
  newSignedItems: EnrichedDoc[];
  pendingCount: number;
}

interface SiteGroup {
  siteId: string;
  siteName: string;
  typeGroups: TypeGroup[];
  totalCount: number;
  signedItems: EnrichedDoc[];
  newSignedItems: EnrichedDoc[];
  pendingCount: number;
}

const MONTH_NAMES_ES = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
  'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
];

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${MONTH_NAMES_ES[m - 1]} ${y}`;
}

function toMonthKey(iso?: string): string {
  if (!iso) return 'sin-fecha';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'sin-fecha';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const SiteDocumentsBrowser: React.FC<SiteDocumentsBrowserProps> = ({
  documents,
  employees,
  sites,
  contratos,
  activeTab,
  onMarkDownloaded,
  onDeleteDoc,
  showNotification,
}) => {
  // Filtros locales de la vista por sucursal
  const [selectedSiteFilter, setSelectedSiteFilter] = useState<string>('all');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('all');
  const [periodFilter, setPeriodFilter] = useState<string>('last30'); // 'last30' | 'all' | 'YYYY-MM'
  const [downloadFilter, setDownloadFilter] = useState<'all' | 'new_only' | 'downloaded_only'>('all');

  // Expansión / colapso de sucursales (guardamos las colapsadas para que por defecto vengan abiertas cuando hay pocas)
  const [collapsedSites, setCollapsedSites] = useState<Record<string, boolean>>({});

  // Selección manual de documentos firmados
  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());

  // Estados de descarga
  const [downloadingSingleId, setDownloadingSingleId] = useState<string | null>(null);
  const [zipProgress, setZipProgress] = useState<{ label: string; completed: number; total: number } | null>(null);

  // 1. Enriquecer todos los documentos recibidos (ya filtrados por activeTab y searchTerm en DocumentsPage)
  const enrichedDocs = useMemo<EnrichedDoc[]>(() => {
    return documents.map((doc) => {
      const resolvedSite = resolveDocumentSite(doc, employees, sites, contratos);
      const emp = employees.find((e) => e.id === doc.assignedTo);
      const employeeName = emp
        ? `${emp.firstName} ${emp.lastNamePaterno}`.trim()
        : doc.metadata?.signerName || 'Usuario Desconocido';
      const employeeRut = emp?.rut || doc.metadata?.rut || '';
      const isSigned = doc.status === 'signed' && !!doc.signedUrl;
      const isDownloaded = Boolean(doc.downloadedByAdminAt);
      return {
        doc,
        siteId: resolvedSite.siteId,
        siteName: resolvedSite.siteName,
        employeeName,
        employeeRut,
        signedFileName: buildSignedFileName(doc),
        monthKey: toMonthKey(doc.createdAt),
        isSigned,
        isDownloaded,
        isNewSigned: isSigned && !isDownloaded,
      };
    });
  }, [documents, employees, sites, contratos]);

  // Opciones dinámicas para los filtros
  const availableSites = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const item of enrichedDocs) {
      const existing = map.get(item.siteId);
      if (existing) {
        existing.count++;
      } else {
        map.set(item.siteId, { id: item.siteId, name: item.siteName, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
  }, [enrichedDocs]);

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    for (const item of enrichedDocs) {
      set.add(item.doc.type || 'Otro');
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [enrichedDocs]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const item of enrichedDocs) {
      if (item.monthKey !== 'sin-fecha') set.add(item.monthKey);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [enrichedDocs]);

  // 2. Aplicar filtros específicos de la vista por sucursal
  const visibleItems = useMemo(() => {
    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return enrichedDocs.filter((item) => {
      if (selectedSiteFilter !== 'all' && item.siteId !== selectedSiteFilter) return false;
      if (selectedTypeFilter !== 'all' && (item.doc.type || 'Otro') !== selectedTypeFilter) return false;

      if (periodFilter === 'last30') {
        const createdMs = item.doc.createdAt ? new Date(item.doc.createdAt).getTime() : 0;
        if (createdMs && createdMs < thirtyDaysAgoMs) return false;
      } else if (periodFilter !== 'all') {
        if (item.monthKey !== periodFilter) return false;
      }

      if (downloadFilter === 'new_only' && !item.isNewSigned) return false;
      if (downloadFilter === 'downloaded_only' && !(item.isSigned && item.isDownloaded)) return false;

      return true;
    });
  }, [enrichedDocs, selectedSiteFilter, selectedTypeFilter, periodFilter, downloadFilter]);

  // 3. Agrupar jerárquicamente: Sucursal -> Tipo de Documento -> Documentos ordenados por más recientes
  const siteGroups = useMemo<SiteGroup[]>(() => {
    const bySite = new Map<string, { siteId: string; siteName: string; items: EnrichedDoc[] }>();

    for (const item of visibleItems) {
      let sg = bySite.get(item.siteId);
      if (!sg) {
        sg = { siteId: item.siteId, siteName: item.siteName, items: [] };
        bySite.set(item.siteId, sg);
      }
      sg.items.push(item);
    }

    const groups: SiteGroup[] = [];

    for (const sg of bySite.values()) {
      const byType = new Map<string, EnrichedDoc[]>();
      for (const item of sg.items) {
        const t = item.doc.type || 'Otro';
        if (!byType.has(t)) byType.set(t, []);
        byType.get(t)!.push(item);
      }

      const typeGroups: TypeGroup[] = Array.from(byType.entries())
        .map(([typeName, items]) => {
          const sorted = [...items].sort((a, b) => {
            // Primero los nuevos firmados, luego fecha desc, luego nombre trabajador
            if (a.isNewSigned !== b.isNewSigned) return a.isNewSigned ? -1 : 1;
            const tA = a.doc.createdAt ? new Date(a.doc.createdAt).getTime() : 0;
            const tB = b.doc.createdAt ? new Date(b.doc.createdAt).getTime() : 0;
            if (tB !== tA) return tB - tA;
            return a.employeeName.localeCompare(b.employeeName, 'es', { sensitivity: 'base' });
          });
          const signedItems = sorted.filter((i) => i.isSigned);
          const newSignedItems = sorted.filter((i) => i.isNewSigned);
          const pendingCount = sorted.filter((i) => !i.isSigned).length;
          return { typeName, items: sorted, signedItems, newSignedItems, pendingCount };
        })
        .sort((a, b) => a.typeName.localeCompare(b.typeName, 'es', { sensitivity: 'base' }));

      const signedItems = sg.items.filter((i) => i.isSigned);
      const newSignedItems = sg.items.filter((i) => i.isNewSigned);
      const pendingCount = sg.items.filter((i) => !i.isSigned).length;

      groups.push({
        siteId: sg.siteId,
        siteName: sg.siteName,
        typeGroups,
        totalCount: sg.items.length,
        signedItems,
        newSignedItems,
        pendingCount,
      });
    }

    // Priorizar sucursales con nuevos firmados pendientes de bajar, luego alfabético
    return groups.sort((a, b) => {
      if (a.newSignedItems.length > 0 && b.newSignedItems.length === 0) return -1;
      if (b.newSignedItems.length > 0 && a.newSignedItems.length === 0) return 1;
      return a.siteName.localeCompare(b.siteName, 'es', { sensitivity: 'base' });
    });
  }, [visibleItems]);

  // Resumen superior
  const totalNewSignedVisible = useMemo(
    () => visibleItems.filter((i) => i.isNewSigned).length,
    [visibleItems]
  );

  const selectedVisibleDocs = useMemo(
    () => visibleItems.filter((i) => i.isSigned && selectedDocIds.has(i.doc.id)),
    [visibleItems, selectedDocIds]
  );

  // Handlers de selección
  const toggleDocSelection = (docId: string) => {
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const toggleGroupSelection = (items: EnrichedDoc[]) => {
    const ids = items.filter((i) => i.isSigned).map((i) => i.doc.id);
    if (ids.length === 0) return;
    const allSelected = ids.every((id) => selectedDocIds.has(id));
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        ids.forEach((id) => next.delete(id));
      } else {
        ids.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  // Descarga individual con nombre exacto "<Original> Firmado.pdf"
  const handleDownloadSingle = async (item: EnrichedDoc) => {
    if (!item.isSigned || downloadingSingleId || zipProgress) return;
    setDownloadingSingleId(item.doc.id);
    try {
      const { fileName } = await downloadSingleSignedDocument(item.doc);
      await onMarkDownloaded([item.doc.id]);
      showNotification(`Descargado: ${fileName}`, 'success');
    } catch (err: any) {
      showNotification(err?.message || 'Error al descargar el documento.', 'error');
    } finally {
      setDownloadingSingleId(null);
    }
  };

  // Descarga grupal en .ZIP (con subcarpetas automáticas si hay >1 tipo)
  const handleDownloadZip = async (
    items: EnrichedDoc[],
    archiveParts: Array<string | undefined | null>,
    label: string,
  ) => {
    const signedDocs = items.filter((i) => i.isSigned).map((i) => i.doc);
    if (signedDocs.length === 0 || zipProgress) return;

    const distinctTypes = new Set(signedDocs.map((d) => d.type || 'Otro'));
    const groupByTypeSubfolders = distinctTypes.size > 1;
    const periodTag =
      periodFilter === 'last30'
        ? new Date().toISOString().slice(0, 7)
        : periodFilter === 'all'
          ? 'Historial'
          : periodFilter;
    const zipFileName = buildZipArchiveFileName([...archiveParts, periodTag]);

    setZipProgress({ label, completed: 0, total: signedDocs.length });
    try {
      const result = await downloadSignedDocumentsZip(signedDocs, {
        zipFileName,
        groupByTypeSubfolders,
        onProgress: (completed, total) => setZipProgress({ label, completed, total }),
      });

      if (result.downloadedIds.length > 0) {
        await onMarkDownloaded(result.downloadedIds);
        // Limpiar de selección los ya descargados
        setSelectedDocIds((prev) => {
          const next = new Set(prev);
          result.downloadedIds.forEach((id) => next.delete(id));
          return next;
        });
      }

      if (result.failedDocs.length === 0 && result.downloadedIds.length > 0) {
        showNotification(
          `ZIP descargado con ${result.downloadedIds.length} documento${result.downloadedIds.length !== 1 ? 's' : ''}${groupByTypeSubfolders ? ' organizados en carpetas por tipo' : ''}.`,
          'success'
        );
      } else if (result.downloadedIds.length > 0 && result.failedDocs.length > 0) {
        showNotification(
          `ZIP descargado con ${result.downloadedIds.length} archivo(s). ${result.failedDocs.length} no pudieron descargarse.`,
          'warning'
        );
      } else {
        showNotification('No se pudo descargar ninguno de los documentos seleccionados.', 'error');
      }
    } catch (err: any) {
      showNotification(err?.message || 'Error al generar el paquete ZIP.', 'error');
    } finally {
      setZipProgress(null);
    }
  };

  const isSiteExpanded = (siteId: string) => {
    if (selectedSiteFilter !== 'all') return true;
    if (siteId in collapsedSites) return !collapsedSites[siteId];
    return siteGroups.length <= 4;
  };

  const toggleSiteCollapse = (siteId: string) => {
    const currentlyExpanded = isSiteExpanded(siteId);
    setCollapsedSites((prev) => ({ ...prev, [siteId]: currentlyExpanded }));
  };

  const hasActiveFilters =
    selectedSiteFilter !== 'all' ||
    selectedTypeFilter !== 'all' ||
    periodFilter !== 'last30' ||
    downloadFilter !== 'all';

  return (
    <div className="space-y-4">
      {/* ── BARRA DE FILTROS AVANZADOS POR SUCURSAL / TIPO / PERÍODO / DESCARGA ── */}
      <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black text-slate-700 uppercase tracking-wider">
            <Filter size={14} className="text-blue-600" />
            <span>Filtros por Sucursal y Tipo</span>
            {totalNewSignedVisible > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-black">
                <Sparkles size={11} />
                {totalNewSignedVisible} nuevo{totalNewSignedVisible !== 1 ? 's' : ''} por descargar
              </span>
            )}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSelectedSiteFilter('all');
                setSelectedTypeFilter('all');
                setPeriodFilter('last30');
                setDownloadFilter('all');
              }}
              className="text-[11px] font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1 transition-colors"
            >
              <X size={13} /> Restablecer filtros
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {/* 1. Sucursal / Instalación */}
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
              Sucursal / Instalación
            </label>
            <select
              value={selectedSiteFilter}
              onChange={(e) => setSelectedSiteFilter(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              <option value="all">Todas las sucursales ({availableSites.length})</option>
              {availableSites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.count})
                </option>
              ))}
            </select>
          </div>

          {/* 2. Tipo de documento */}
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
              Tipo de documento
            </label>
            <select
              value={selectedTypeFilter}
              onChange={(e) => setSelectedTypeFilter(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              <option value="all">Todos los tipos</option>
              {availableTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Período de carga */}
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
              Período de carga
            </label>
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              <option value="last30">Últimos 30 días (recientes)</option>
              <option value="all">Todo el historial</option>
              {availableMonths.map((mk) => (
                <option key={mk} value={mk}>
                  Mes: {formatMonthLabel(mk)}
                </option>
              ))}
            </select>
          </div>

          {/* 4. Estado de descarga */}
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
              Control de descarga
            </label>
            <select
              value={downloadFilter}
              onChange={(e) => setDownloadFilter(e.target.value as any)}
              disabled={activeTab === 'pending'}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:opacity-50"
            >
              <option value="all">Todos los estados</option>
              <option value="new_only">Solo nuevos firmados (sin bajar)</option>
              <option value="downloaded_only">Ya descargados</option>
            </select>
          </div>
        </div>
      </div>

      {/* ── PROGRESO DE GENERACIÓN DE ZIP ── */}
      {zipProgress && (
        <div className="bg-blue-600 text-white px-5 py-3.5 rounded-2xl shadow-lg flex items-center justify-between gap-4 animate-in fade-in duration-150">
          <div className="flex items-center gap-3 min-w-0">
            <Loader2 size={18} className="animate-spin shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-wider truncate">
                Preparando ZIP — {zipProgress.label}
              </p>
              <p className="text-[11px] text-blue-100 font-medium">
                Empaquetando {zipProgress.completed} de {zipProgress.total} documento{zipProgress.total !== 1 ? 's' : ''}...
              </p>
            </div>
          </div>
          <span className="text-sm font-black tabular-nums shrink-0">
            {Math.round((zipProgress.completed / Math.max(1, zipProgress.total)) * 100)}%
          </span>
        </div>
      )}

      {/* ── BARRA DE SELECCIÓN MÚLTIPLE ── */}
      {selectedVisibleDocs.length > 0 && (
        <div className="sticky top-2 z-20 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex flex-wrap items-center justify-between gap-3 animate-in fade-in duration-150">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-xl bg-emerald-500 text-white font-black text-xs flex items-center justify-center">
              {selectedVisibleDocs.length}
            </span>
            <span className="text-xs font-bold">
              documento{selectedVisibleDocs.length !== 1 ? 's' : ''} firmado{selectedVisibleDocs.length !== 1 ? 's' : ''} seleccionado{selectedVisibleDocs.length !== 1 ? 's' : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedDocIds(new Set())}
              className="px-3 py-2 text-xs font-bold text-slate-300 hover:text-white transition-colors"
            >
              Limpiar
            </button>
            <button
              type="button"
              disabled={!!zipProgress}
              onClick={() => {
                const uniqueSites = new Set(selectedVisibleDocs.map((d) => d.siteName));
                const siteLabel = uniqueSites.size === 1 ? Array.from(uniqueSites)[0] : 'Seleccion';
                void handleDownloadZip(
                  selectedVisibleDocs,
                  [siteLabel, 'Seleccionados'],
                  `Selección (${selectedVisibleDocs.length})`
                );
              }}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all disabled:opacity-50"
            >
              <FileArchive size={15} />
              Descargar ZIP ({selectedVisibleDocs.length})
            </button>
          </div>
        </div>
      )}

      {/* ── LISTADO POR SUCURSAL -> TIPO DE DOCUMENTO ── */}
      {siteGroups.length === 0 ? (
        <div className="py-16 px-6 flex flex-col items-center justify-center bg-white rounded-3xl border-2 border-dashed border-slate-200 text-center">
          <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mb-4 text-slate-300">
            <FolderOpen size={30} />
          </div>
          <p className="text-slate-600 font-black text-base">No hay documentos para estos filtros</p>
          <p className="text-slate-400 text-xs font-medium mt-1 max-w-md">
            {periodFilter === 'last30'
              ? 'No se encontraron documentos cargados en los últimos 30 días. Puedes cambiar el período a "Todo el historial" para ver cargas anteriores.'
              : 'Prueba ajustando la sucursal, el tipo de documento o el estado de firma.'}
          </p>
          {periodFilter === 'last30' && (
            <button
              type="button"
              onClick={() => setPeriodFilter('all')}
              className="mt-4 px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-black uppercase tracking-wider transition-all"
            >
              Ver todo el historial
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {siteGroups.map((sg) => {
            const expanded = isSiteExpanded(sg.siteId);
            return (
              <div
                key={sg.siteId}
                className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden"
              >
                {/* CABECERA DE SUCURSAL */}
                <div className="p-4 sm:px-6 bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => toggleSiteCollapse(sg.siteId)}
                    className="flex items-center gap-3 text-left min-w-0 flex-1"
                  >
                    <div className="w-10 h-10 rounded-xl bg-white/10 text-emerald-400 flex items-center justify-center shrink-0">
                      <Building2 size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm sm:text-base font-black uppercase tracking-wide truncate">
                          {sg.siteName}
                        </h3>
                        {expanded ? (
                          <ChevronDown size={16} className="text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight size={16} className="text-slate-400 shrink-0" />
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          {sg.signedItems.length} firmado{sg.signedItems.length !== 1 ? 's' : ''}
                        </span>
                        {sg.newSignedItems.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500 text-white font-black">
                            {sg.newSignedItems.length} nuevo{sg.newSignedItems.length !== 1 ? 's' : ''}
                          </span>
                        )}
                        {sg.pendingCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            {sg.pendingCount} pendiente{sg.pendingCount !== 1 ? 's' : ''}
                          </span>
                        )}
                        <span className="text-slate-400">
                          {sg.typeGroups.length} tipo{sg.typeGroups.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>
                  </button>

                  {/* Botones de descarga rápida de toda la sucursal */}
                  {sg.signedItems.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {sg.newSignedItems.length > 0 && (
                        <button
                          type="button"
                          disabled={!!zipProgress}
                          onClick={() =>
                            void handleDownloadZip(
                              sg.newSignedItems,
                              [sg.siteName, 'Nuevos Firmados'],
                              `${sg.siteName} (Nuevos)`
                            )
                          }
                          className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all shadow-md disabled:opacity-50"
                          title="Descarga solo los documentos firmados que aún no has descargado"
                        >
                          <Sparkles size={13} />
                          ZIP Nuevos ({sg.newSignedItems.length})
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!!zipProgress}
                        onClick={() =>
                          void handleDownloadZip(
                            sg.signedItems,
                            [sg.siteName],
                            sg.siteName
                          )
                        }
                        className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/15 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all disabled:opacity-50"
                        title={
                          sg.typeGroups.length > 1
                            ? 'Descarga un ZIP con subcarpetas separadas por tipo de documento'
                            : 'Descarga todos los documentos firmados de esta sucursal en ZIP'
                        }
                      >
                        <FileArchive size={13} />
                        ZIP Sucursal ({sg.signedItems.length})
                      </button>
                    </div>
                  )}
                </div>

                {/* SUBGRUPOS POR TIPO DE DOCUMENTO */}
                {expanded && (
                  <div className="divide-y divide-slate-100">
                    {sg.typeGroups.map((tg) => {
                      const allTypeSignedSelected =
                        tg.signedItems.length > 0 &&
                        tg.signedItems.every((i) => selectedDocIds.has(i.doc.id));

                      return (
                        <div key={`${sg.siteId}__${tg.typeName}`} className="bg-white">
                          {/* Cabecera del Tipo de Documento */}
                          <div className="px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {tg.signedItems.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => toggleGroupSelection(tg.signedItems)}
                                  title="Seleccionar todos los firmados de este tipo"
                                  className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                                    allTypeSignedSelected
                                      ? 'bg-blue-600 border-blue-600 text-white'
                                      : 'bg-white border-slate-300 text-transparent hover:border-blue-400'
                                  }`}
                                >
                                  <Check size={12} />
                                </button>
                              )}
                              <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 text-[11px] font-black uppercase tracking-wider">
                                {tg.typeName}
                              </span>
                              <span className="text-xs font-bold text-slate-500">
                                {tg.signedItems.length} firmado{tg.signedItems.length !== 1 ? 's' : ''}
                                {tg.pendingCount > 0 ? ` · ${tg.pendingCount} pendiente${tg.pendingCount !== 1 ? 's' : ''}` : ''}
                              </span>
                            </div>

                            {tg.signedItems.length > 0 && (
                              <div className="flex items-center gap-2 shrink-0">
                                {tg.newSignedItems.length > 0 && (
                                  <button
                                    type="button"
                                    disabled={!!zipProgress}
                                    onClick={() =>
                                      void handleDownloadZip(
                                        tg.newSignedItems,
                                        [sg.siteName, tg.typeName, 'Nuevos'],
                                        `${sg.siteName} · ${tg.typeName} (Nuevos)`
                                      )
                                    }
                                    className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all disabled:opacity-50"
                                  >
                                    <Sparkles size={12} />
                                    Solo nuevos ({tg.newSignedItems.length})
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={!!zipProgress}
                                  onClick={() =>
                                    void handleDownloadZip(
                                      tg.signedItems,
                                      [sg.siteName, tg.typeName],
                                      `${sg.siteName} · ${tg.typeName}`
                                    )
                                  }
                                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all shadow-sm disabled:opacity-50"
                                >
                                  <FileArchive size={12} />
                                  Descargar ZIP ({tg.signedItems.length})
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Filas de documentos */}
                          <div className="divide-y divide-slate-50">
                            {tg.items.map((item) => {
                              const isSelected = selectedDocIds.has(item.doc.id);
                              const isDownloadingThis = downloadingSingleId === item.doc.id;
                              const downloadedDateStr = item.doc.downloadedByAdminAt
                                ? new Date(item.doc.downloadedByAdminAt).toLocaleString('es-CL', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : '';

                              return (
                                <div
                                  key={item.doc.id}
                                  className={`px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                                    isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/80'
                                  }`}
                                >
                                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                                    {item.isSigned ? (
                                      <button
                                        type="button"
                                        onClick={() => toggleDocSelection(item.doc.id)}
                                        className={`mt-0.5 sm:mt-0 w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                                          isSelected
                                            ? 'bg-blue-600 border-blue-600 text-white'
                                            : 'bg-white border-slate-300 text-transparent hover:border-blue-400'
                                        }`}
                                      >
                                        <Check size={12} />
                                      </button>
                                    ) : (
                                      <div className="w-5 h-5 shrink-0" />
                                    )}

                                    <div
                                      className={`p-2 rounded-xl shrink-0 ${
                                        item.isSigned
                                          ? 'bg-emerald-50 text-emerald-600'
                                          : 'bg-amber-50 text-amber-600'
                                      }`}
                                    >
                                      <FileText size={16} />
                                    </div>

                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-sm font-black text-slate-800 truncate">
                                          {item.employeeName}
                                        </p>
                                        {item.employeeRut && (
                                          <span className="text-[10px] font-bold text-slate-400">
                                            {item.employeeRut}
                                          </span>
                                        )}
                                        {item.isNewSigned && (
                                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[9px] font-black uppercase tracking-wider">
                                            Nuevo firmado
                                          </span>
                                        )}
                                        {item.isSigned && item.isDownloaded && (
                                          <span
                                            title={`Descargado el ${downloadedDateStr}`}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[9px] font-black uppercase tracking-wider"
                                          >
                                            <CheckCircle2 size={10} className="text-emerald-600" />
                                            Descargado
                                          </span>
                                        )}
                                        {!item.isSigned && (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[9px] font-black uppercase tracking-wider">
                                            <Clock size={10} />
                                            Pendiente
                                          </span>
                                        )}
                                      </div>

                                      <p
                                        className="text-xs font-semibold text-slate-600 truncate mt-0.5"
                                        title={item.isSigned ? item.signedFileName : item.doc.originalFileName || item.doc.title}
                                      >
                                        {item.isSigned ? item.signedFileName : (item.doc.originalFileName || item.doc.title)}
                                      </p>

                                      <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-400 mt-0.5">
                                        <span className="inline-flex items-center gap-1">
                                          <Calendar size={10} />
                                          Cargado: {new Date(item.doc.createdAt).toLocaleDateString('es-CL')}
                                        </span>
                                        {item.doc.signedAt && (
                                          <>
                                            <span>•</span>
                                            <span className="text-emerald-600">
                                              Firmado: {new Date(item.doc.signedAt).toLocaleDateString('es-CL')}
                                            </span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Acciones por documento */}
                                  <div className="flex items-center gap-2 sm:justify-end shrink-0 pl-8 sm:pl-0">
                                    {item.isSigned ? (
                                      <button
                                        type="button"
                                        disabled={isDownloadingThis || !!zipProgress}
                                        onClick={() => void handleDownloadSingle(item)}
                                        className={`px-3.5 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all disabled:opacity-50 ${
                                          item.isDownloaded
                                            ? 'bg-slate-100 hover:bg-emerald-600 text-slate-700 hover:text-white'
                                            : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-100'
                                        }`}
                                      >
                                        {isDownloadingThis ? (
                                          <Loader2 size={13} className="animate-spin" />
                                        ) : (
                                          <Download size={13} />
                                        )}
                                        Descargar
                                      </button>
                                    ) : (
                                      <a
                                        href={item.doc.originalUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-all"
                                        title="Ver Original"
                                      >
                                        <Eye size={15} />
                                      </a>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onDeleteDoc(item.doc)}
                                      className="p-2 bg-rose-50 hover:bg-rose-100 text-rose-500 rounded-xl transition-all"
                                      title="Eliminar Registro"
                                    >
                                      <Trash2 size={15} />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SiteDocumentsBrowser;
