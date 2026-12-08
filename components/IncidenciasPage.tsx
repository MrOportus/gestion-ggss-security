import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle,
  ChevronRight,
  Clock,
  FileText,
  Image,
  Loader2,
  MapPin,
  Plus,
  X,
  AlertCircle,
  BookOpen,
  ClipboardCheck,
  Activity,
  WifiOff,
  RefreshCw,
  CloudOff,
  Search,
} from 'lucide-react';
import { normalizeText } from '../lib/textUtils';
import { useAppStore } from '../store/useAppStore';
import { SyncQueueService } from '../lib/SyncQueueService';
import { captureAndCompressPhoto, blobToDataUrl } from '../lib/imageUtils';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import {
  RegistroTipo,
  RegistroCategoria,
  RegistroPrioridad,
  RegistroEstado,
  RegistroNovedad,
} from '../types';
import {
  collection,
  query,
  where,
  getDocs,
  orderBy,
  limit,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import NovedadesPendientes from './novedades/NovedadesPendientes';

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Calcula la fecha operacional respetando turnos nocturnos */
function calcularFechaOperacional(turnoInicio?: string): string {
  const now = new Date();
  // Si hay turno iniciado, usar la fecha del check_in como base operacional
  if (turnoInicio) {
    const inicio = new Date(turnoInicio);
    const d = inicio;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Determina visibilidad automática para el Mandante según categoría y tipo */
function calcularVisibilidadMandante(categoria: RegistroCategoria, tipo: RegistroTipo): boolean {
  const visiblesParaMandante: RegistroCategoria[] = [
    'infraestructura',
    'seguridad',
    'alarma',
    'persona_sospechosa',
    'emergencia',
    'daño_desperfecto',
    'acceso_personas',
    'acceso_vehiculos',
    'entrega_recepcion_turno',
    'objeto_encontrado',
  ];
  if (tipo === 'incidencia') return true;
  return visiblesParaMandante.includes(categoria);
}

// ─── Configuración de Categorías ────────────────────────────────────────────

const CATEGORIAS: { value: RegistroCategoria; label: string; icon: string }[] = [
  { value: 'acceso_personas', label: 'Acceso de personas', icon: '🚶' },
  { value: 'acceso_vehiculos', label: 'Acceso de vehículos', icon: '🚗' },
  { value: 'alarma', label: 'Alarmas', icon: '🚨' },
  { value: 'objeto_encontrado', label: 'Objeto encontrado', icon: '📦' },
  { value: 'emergencia', label: 'Emergencia', icon: '🆘' },
  { value: 'requiere_seguimiento', label: 'Requiere seguimiento', icon: '👁️' },
  { value: 'otro', label: 'Otro', icon: '📝' },
];

const PRIORIDAD_CONFIG: Record<RegistroPrioridad, { label: string; color: string; bg: string; border: string }> = {
  informativa: { label: 'Informativa', color: 'text-blue-600', bg: 'bg-blue-50', border: 'border-blue-200' },
  media:       { label: 'Media',       color: 'text-yellow-600', bg: 'bg-yellow-50', border: 'border-yellow-200' },
  alta:        { label: 'Alta',        color: 'text-orange-600', bg: 'bg-orange-50', border: 'border-orange-200' },
  critica:     { label: 'Crítica',     color: 'text-red-600',    bg: 'bg-red-50',    border: 'border-red-200' },
};

// ─── Tipos internos del componente ──────────────────────────────────────────

type VistaInterna = 'lista' | 'registros' | 'formulario' | 'detalle';

interface FormState {
  tipoRegistro: RegistroTipo;
  categoria: RegistroCategoria | '';
  descripcion: string;
  ubicacionInstalacion: string;
  prioridad: RegistroPrioridad;
  fotos: string[]; // Base64 o URL preview
  fotosBlob: Blob[]; // Para subir
}

interface RegistroListItem {
  id: string;
  tipoRegistro: RegistroTipo;
  categoria: RegistroCategoria;
  descripcion: string;
  estado: RegistroEstado;
  prioridad: RegistroPrioridad;
  fechaHoraDispositivo?: string;
  evidencias?: string[];
  sucursalNombre?: string;
  autorNombre: string;     // Nombre del guardia que lo registró
  autorUid: string;        // Para saber si es registro propio
  ubicacionInstalacion?: string;
}

const MAX_REGISTROS_RECIENTES = 50;
const VENTANA_DIAS_REGISTROS = 7;
const VENTANA_DIAS_MES = 30;
const MAX_BUSQUEDA_SEMANA = 300;
const MAX_BUSQUEDA_MES = 500;

// ─── Componente Principal ───────────────────────────────────────────────────

interface IncidenciasPageProps {
  onBack: () => void;
  activeLog?: { id: string; timestamp: string; siteId?: string | number; siteName?: string; shiftId?: string };
  currentSite?: { id: number | string; name: string };
  employee: { id: string; firstName: string; lastNamePaterno: string; cargo: string };
}

const IncidenciasPage: React.FC<IncidenciasPageProps> = ({ onBack, activeLog, currentSite, employee }) => {
  const currentUser = useAppStore(state => state.currentUser);
  const addRegistroNovedad = useAppStore(state => state.addRegistroNovedad);
  const showNotification = useAppStore(state => state.showNotification);
  const isSyncing = useAppStore(state => state.isSyncing);
  const { connected } = useNetworkStatus();

  const [vista, setVista] = useState<VistaInterna>('lista');
  const [registros, setRegistros] = useState<RegistroListItem[]>([]);
  const [loadingRegistros, setLoadingRegistros] = useState(false);
  const [busquedaRegistros, setBusquedaRegistros] = useState('');
  const [alcanceBusqueda, setAlcanceBusqueda] = useState<'semana' | 'mes'>('semana');
  const [registrosBusqueda, setRegistrosBusqueda] = useState<RegistroListItem[] | null>(null);
  const [loadingBusqueda, setLoadingBusqueda] = useState(false);
  const alcanceCargadoRef = useRef<'semana' | 'mes' | null>(null);
  const [registroDetalle, setRegistroDetalle] = useState<RegistroListItem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  const [form, setForm] = useState<FormState>({
    tipoRegistro: 'novedad',
    categoria: '',
    descripcion: '',
    ubicacionInstalacion: '',
    prioridad: 'informativa',
    fotos: [],
    fotosBlob: [],
  });

  const [fotoSeleccionada, setFotoSeleccionada] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [imageRetryCount, setImageRetryCount] = useState<Record<string, number>>({});
  const prevIsSyncingRef = useRef(isSyncing);

  // Sucursal activa: preferir la del turno activo, sino la asignada
  const sucursalActiva = activeLog?.siteId ?? currentSite?.id;

  // ── Bloqueo estricto sin turno activo ────────────────────────────────────
  const turnoActivo = !!activeLog;

  // ── Helper: parsear un documento Firestore a RegistroListItem ────────────
  const parseDocToItem = (d: any): RegistroListItem | null => {
    const data = d.data ? d.data() : d;
    if (!data.tipoRegistro) return null; // Ignorar registros viejos sin tipoRegistro
    return {
      id: d.id,
      tipoRegistro: data.tipoRegistro,
      categoria: data.categoria,
      descripcion: data.descripcion,
      estado: data.estado || 'registrada',
      prioridad: data.prioridad || 'informativa',
      fechaHoraDispositivo: data.fechaHoraDispositivo,
      evidencias: data.evidencias,
      sucursalNombre: data.sucursalNombre,
      autorNombre: data.autorNombre || 'Guardia',
      autorUid: data.autorUid,
      ubicacionInstalacion: data.ubicacionInstalacion,
    };
  };

  // ── Helper compartido de consulta por ventana de días y tope ─────────────
  const consultarRegistrosPorVentana = useCallback(async (dias: number, maxDocs: number): Promise<RegistroListItem[]> => {
    if (!currentUser || !sucursalActiva) return [];
    const cutoffIso = new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString();
    const sucursalQueryVal =
      typeof sucursalActiva === 'string' && !isNaN(Number(sucursalActiva))
        ? Number(sucursalActiva)
        : sucursalActiva;

    const q = query(
      collection(db, 'novedades'),
      where('sucursalId', '==', sucursalQueryVal),
      where('creadoEn', '>=', cutoffIso),
      orderBy('creadoEn', 'desc'),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    const serverItems = snap.docs.map(parseDocToItem).filter(Boolean) as RegistroListItem[];
    const serverIds = new Set(serverItems.map(item => item.id));

    // Preservar registros pendientes locales (offline) de esta sucursal dentro de la ventana
    const localPending = (useAppStore.getState().novedades || [])
      .filter((n: any) => {
        if (!n || serverIds.has(n.id)) return false;
        if (String(n.sucursalId ?? n.siteId ?? '') !== String(sucursalActiva)) return false;
        const ts = n.creadoEn || n.fechaHoraDispositivo || n.timestamp || '';
        return !ts || ts >= cutoffIso;
      })
      .map(parseDocToItem)
      .filter(Boolean) as RegistroListItem[];

    return [...localPending, ...serverItems]
      .sort((a, b) => String(b.fechaHoraDispositivo || '').localeCompare(String(a.fechaHoraDispositivo || '')))
      .slice(0, maxDocs);
  }, [currentUser, sucursalActiva]);

  // ── Cargar registros recientes bajo demanda (últimos 7 días, tope silencioso de 50) ──
  const cargarRegistros = useCallback(async () => {
    if (!currentUser || !sucursalActiva) return;
    setLoadingRegistros(true);
    try {
      const merged = await consultarRegistrosPorVentana(VENTANA_DIAS_REGISTROS, MAX_REGISTROS_RECIENTES);
      setRegistros(merged);
      setRegistroDetalle(prev => {
        if (!prev) return prev;
        const updated = merged.find(item => item.id === prev.id);
        return updated || prev;
      });
    } catch (err) {
      console.warn('[IncidenciasPage] Error cargando registros:', err);
    } finally {
      setLoadingRegistros(false);
    }
  }, [currentUser, sucursalActiva, consultarRegistrosPorVentana]);

  // ── Cargar universo ampliado para búsqueda (última semana o último mes) ──
  const cargarUniversoBusqueda = useCallback(async (alcance: 'semana' | 'mes', force = false) => {
    if (!currentUser || !sucursalActiva) return;
    if (!force && alcanceCargadoRef.current === alcance && registrosBusqueda !== null) return;
    setLoadingBusqueda(true);
    try {
      const dias = alcance === 'mes' ? VENTANA_DIAS_MES : VENTANA_DIAS_REGISTROS;
      const maxDocs = alcance === 'mes' ? MAX_BUSQUEDA_MES : MAX_BUSQUEDA_SEMANA;
      const items = await consultarRegistrosPorVentana(dias, maxDocs);
      alcanceCargadoRef.current = alcance;
      setRegistrosBusqueda(items);
    } catch (err) {
      console.warn('[IncidenciasPage] Error cargando búsqueda de registros:', err);
    } finally {
      setLoadingBusqueda(false);
    }
  }, [currentUser, sucursalActiva, registrosBusqueda, consultarRegistrosPorVentana]);

  const handleAbrirRegistros = () => {
    setBusquedaRegistros('');
    setAlcanceBusqueda('semana');
    setRegistrosBusqueda(null);
    alcanceCargadoRef.current = null;
    setVista('registros');
    void cargarRegistros();
  };

  // Si hay búsqueda activa en la vista de registros, cargar el alcance elegido (semana o mes)
  useEffect(() => {
    if (vista !== 'registros') return;
    const term = busquedaRegistros.trim();
    if (!term) return;
    const timer = setTimeout(() => {
      void cargarUniversoBusqueda(alcanceBusqueda);
    }, 250);
    return () => clearTimeout(timer);
  }, [vista, busquedaRegistros, alcanceBusqueda, cargarUniversoBusqueda]);

  // Actualizar contador de pendientes y refrescar solo si el guardia está viendo registros
  useEffect(() => {
    SyncQueueService.getPendingCount(currentUser?.uid).then(setPendingCount).catch(() => {});
    const wasSyncing = prevIsSyncingRef.current;
    prevIsSyncingRef.current = isSyncing;
    if (wasSyncing && !isSyncing && connected && vista === 'registros') {
      alcanceCargadoRef.current = null;
      void cargarRegistros();
      if (busquedaRegistros.trim()) {
        void cargarUniversoBusqueda(alcanceBusqueda, true);
      }
    }
  }, [isSyncing, currentUser, connected, vista, busquedaRegistros, alcanceBusqueda, cargarRegistros, cargarUniversoBusqueda]);

  // ── Resetear prioridad según tipo (eliminado porque siempre es novedad) ──

  // ── Tomar/seleccionar foto ───────────────────────────────────────────────
  const handleAgregarFoto = async (source: 'camera' | 'gallery') => {
    if (form.fotos.length >= 3) {
      showNotification('Máximo 3 fotografías por registro.', 'warning');
      return;
    }
    try {
      const compressedBlob = await captureAndCompressPhoto({
        source,
        quality: 0.7,
        maxWidth: 1024,
      });
      if (!compressedBlob) return;

      const previewUrl = URL.createObjectURL(compressedBlob);
      setForm(f => ({
        ...f,
        fotos: [...f.fotos, previewUrl],
        fotosBlob: [...f.fotosBlob, compressedBlob],
      }));
    } catch (err: any) {
      console.warn('[IncidenciasPage] Error al capturar/comprimir foto:', err);
      showNotification('No se pudo procesar la fotografía. Intente de nuevo.', 'error');
    }
  };

  const revokePreviewUrls = (urls: string[]) => {
    urls.forEach(url => {
      if (url && url.startsWith('blob:')) {
        try { URL.revokeObjectURL(url); } catch { /* noop */ }
      }
    });
  };

  const handleEliminarFoto = (idx: number) => {
    setForm(f => {
      const target = f.fotos[idx];
      if (target) revokePreviewUrls([target]);
      return {
        ...f,
        fotos: f.fotos.filter((_, i) => i !== idx),
        fotosBlob: f.fotosBlob.filter((_, i) => i !== idx),
      };
    });
  };

  // ── Validación del formulario ────────────────────────────────────────────
  const formValido = form.categoria !== '' && form.descripcion.trim().length >= 10;

  // ── Guardar registro (OFFLINE-FIRST) ────────────────────────────────────
  const handleConfirmarRegistro = async () => {
    if (submitting) return;
    if (!currentUser || !employee) return;
    if (!activeLog) {
      setSubmitError('Tu turno ya no está activo. Inicia un nuevo turno para registrar novedades.');
      return;
    }
    if (!formValido) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const categoria = form.categoria as RegistroCategoria;
      const fechaOp = calcularFechaOperacional(activeLog?.timestamp);
      const autorNombre = `${employee.firstName} ${employee.lastNamePaterno}`;

      // ── 1. Construir payload del registro (sin evidencias aún) ───────────
      const data: Omit<RegistroNovedad, 'id' | 'creadoEn' | 'fechaHoraServidor'> = {
        sucursalId: activeLog?.siteId ?? currentSite?.id ?? '',
        sucursalNombre: activeLog?.siteName || currentSite?.name || 'Sin sucursal',
        fechaOperacional: fechaOp,
        tipoRegistro: form.tipoRegistro,
        categoria,
        descripcion: form.descripcion.trim(),
        prioridad: form.prioridad,
        autorUid: currentUser.uid,
        colaboradorId: employee.id,
        autorNombre,
        autorRol: currentUser.role,
        fechaHoraDispositivo: new Date().toISOString(),
        zonaHoraria: 'America/Santiago',
        estado: 'registrada',
        visibleParaMandante: calcularVisibilidadMandante(categoria, form.tipoRegistro),
        ...(activeLog?.id ? { turnoId: activeLog.id } : {}),
        ...(form.ubicacionInstalacion ? { ubicacionInstalacion: form.ubicacionInstalacion } : {}),
      };

      // ── 2. Guardar el registro (offline-first vía addRegistroNovedad) ────
      //    addRegistroNovedad encola internamente y actualiza estado local.
      const registroId = await addRegistroNovedad(data);

      // ── 3. Encolar fotos (si las hay) como UPLOAD_NOVEDAD_PHOTO ─────────
      //    Usar Blob nativo en IndexedDB (evita sobrecarga +33% Base64), con fallback Base64 si IDB no soporta Blobs.
      if (form.fotosBlob.length > 0) {
        const useBlobPayload = SyncQueueService.supportsBlobPayloads();
        for (let i = 0; i < form.fotosBlob.length; i++) {
          const blob = form.fotosBlob[i];
          const payload = useBlobPayload
            ? { registroId, photoBlob: blob, photoIndex: i }
            : { registroId, photoBase64: await blobToDataUrl(blob), photoIndex: i };
          await SyncQueueService.enqueue('UPLOAD_NOVEDAD_PHOTO', payload, currentUser!.uid);
        }
        // Asegurar que la cola procese las fotos si ADD_NOVEDAD ya terminó su ciclo
        void useAppStore.getState().processSyncQueue();
      }

      // ── 4. Éxito inmediato ────────────────────────────────────────
      setSubmitSuccess(true);
      showNotification('Registro guardado. Se sincronizará automáticamente.', 'success');

      setTimeout(() => {
        setSubmitSuccess(false);
        setForm(prev => {
          revokePreviewUrls(prev.fotos);
          return {
            tipoRegistro: 'novedad',
            categoria: '',
            descripcion: '',
            ubicacionInstalacion: '',
            prioridad: 'informativa',
            fotos: [],
            fotosBlob: [],
          };
        });
        setVista('lista');
        // Actualizar contador de pendientes (los registros se cargan bajo demanda al abrir "Ver registros")
        SyncQueueService.getPendingCount(currentUser?.uid).then(setPendingCount).catch(() => {});
      }, 1500);

    } catch (err: any) {
      console.error('[IncidenciasPage] Error guardando registro:', err);
      setSubmitError('Error inesperado. El registro se guardará cuando haya conexión.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNuevoRegistro = () => {
    setForm(prev => {
      revokePreviewUrls(prev.fotos);
      return {
        tipoRegistro: 'novedad',
        categoria: '',
        descripcion: '',
        ubicacionInstalacion: '',
        prioridad: 'informativa',
        fotos: [],
        fotosBlob: [],
      };
    });
    setSubmitError(null);
    setSubmitSuccess(false);
    setVista('formulario');
  };

  // ─── RENDER: Estado de éxito ──────────────────────────────────────────────
  if (submitSuccess) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6 p-8 animate-in zoom-in-95 fade-in duration-500">
        <div className="w-24 h-24 bg-emerald-100 rounded-full flex items-center justify-center shadow-inner">
          <CheckCircle size={56} className="text-emerald-500" />
        </div>
        <div className="text-center space-y-2">
          <h2 className="text-2xl font-black text-slate-800 tracking-tight">¡Registrado! ✓</h2>
          <p className="text-slate-500 font-medium">Guardado localmente.</p>
          {!connected && (
            <p className="text-xs text-amber-600 font-bold bg-amber-50 px-3 py-1.5 rounded-full inline-flex items-center gap-1.5">
              <WifiOff size={12} /> Se sincronizará al recuperar señal
            </p>
          )}
        </div>
        <div className="px-6 py-3 bg-emerald-50 rounded-2xl border border-emerald-100 text-xs font-black uppercase tracking-widest text-emerald-600">
          Volviendo al historial...
        </div>
      </div>
    );
  }

  // ─── RENDER: Sin turno activo (bloqueo estricto) ──────────────────────────
  if (!turnoActivo) {
    return (
      <div className="flex flex-col min-h-screen bg-slate-50">
        <div className="bg-white p-4 flex items-center gap-4 sticky top-0 z-30 shadow-sm border-b">
          <button onClick={onBack} className="p-2 text-slate-500 hover:bg-slate-100 rounded-xl transition-all">
            <ArrowLeft size={24} />
          </button>
          <div>
            <h2 className="font-black text-slate-800 tracking-tight text-lg">Incidencias y Novedades</h2>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Registro de turno</p>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center p-8">
          <div className="bg-white rounded-[2.5rem] p-8 shadow-lg border border-slate-100 text-center space-y-5 max-w-sm w-full">
            <div className="w-16 h-16 bg-amber-100 rounded-2xl flex items-center justify-center mx-auto">
              <AlertCircle size={32} className="text-amber-500" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800 tracking-tight">Sin turno activo</h3>
              <p className="text-slate-500 font-medium mt-2 leading-relaxed">
                No tienes un turno activo.<br />
                Debes iniciar tu turno antes de registrar una incidencia o novedad.
              </p>
            </div>
            <button
              onClick={onBack}
              className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black uppercase tracking-widest text-sm shadow-lg shadow-blue-200 active:scale-95 transition-all"
            >
              Volver al Inicio
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ─── RENDER: Detalle de un registro ──────────────────────────────────────
  if (vista === 'detalle' && registroDetalle) {
    const prio = PRIORIDAD_CONFIG[registroDetalle.prioridad];
    const catLabel = CATEGORIAS.find(c => c.value === registroDetalle.categoria)?.label || registroDetalle.categoria;
    const esPropio = registroDetalle.autorUid === currentUser?.uid;
    return (
      <>
      <div className="flex flex-col min-h-screen bg-slate-50">
        <div className="bg-white p-4 flex items-center gap-4 sticky top-0 z-30 shadow-sm border-b">
          <button onClick={() => setVista('registros')} className="p-2 text-slate-500 hover:bg-slate-100 rounded-xl transition-all">
            <ArrowLeft size={24} />
          </button>
          <div className="flex-1">
            <h2 className="font-black text-slate-800 tracking-tight text-lg">Detalle del registro</h2>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
              {esPropio ? 'Tu registro' : `Registrado por ${registroDetalle.autorNombre}`}
            </p>
          </div>
        </div>
        <div className="p-6 space-y-5 max-w-lg mx-auto w-full pb-20">
          {/* Tipo, prioridad y estado */}
          <div className="flex gap-2 flex-wrap">
            <span className={`px-3 py-1.5 rounded-full text-xs font-black uppercase tracking-widest ${registroDetalle.tipoRegistro === 'incidencia' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>
              {registroDetalle.tipoRegistro}
            </span>
            <span className={`px-3 py-1.5 rounded-full text-xs font-black uppercase tracking-widest ${prio.bg} ${prio.color}`}>
              {prio.label}
            </span>
            <span className="px-3 py-1.5 rounded-full text-xs font-black uppercase tracking-widest bg-emerald-100 text-emerald-700">
              {registroDetalle.estado}
            </span>
            {esPropio && (
              <span className="px-3 py-1.5 rounded-full text-xs font-black uppercase tracking-widest bg-blue-600 text-white">
                Mi registro
              </span>
            )}
          </div>


          {/* Categoría y metadatos */}
          <div className="bg-white rounded-2xl p-5 border border-slate-100 shadow-sm space-y-3 divide-y divide-slate-50">
            <div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Categoría</p>
              <p className="font-bold text-slate-800">{catLabel}</p>
            </div>
            {registroDetalle.ubicacionInstalacion && (
              <div className="pt-3">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Ubicación en instalación</p>
                <p className="font-bold text-slate-800">{registroDetalle.ubicacionInstalacion}</p>
              </div>
            )}
            {registroDetalle.sucursalNombre && (
              <div className="pt-3">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Sucursal</p>
                <p className="font-bold text-slate-800">{registroDetalle.sucursalNombre}</p>
              </div>
            )}
            <div className="pt-3">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Guardia</p>
              <p className="font-bold text-slate-800">
                {esPropio ? `${registroDetalle.autorNombre} (Tú)` : registroDetalle.autorNombre}
              </p>
            </div>
            <div className="pt-3">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Fecha y Hora</p>
              <p className="font-bold text-slate-800">
                {registroDetalle.fechaHoraDispositivo
                  ? new Date(registroDetalle.fechaHoraDispositivo).toLocaleString('es-CL', {
                      day: '2-digit', month: '2-digit', year: 'numeric',
                      hour: '2-digit', minute: '2-digit'
                    })
                  : '--'}
              </p>
            </div>
          </div>


          {/* Descripción */}
          <div className="bg-white rounded-2xl p-5 border border-slate-100 shadow-sm">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Descripción</p>
            <p className="text-slate-700 font-medium leading-relaxed">{registroDetalle.descripcion}</p>
          </div>

          {/* Fotos */}
          {registroDetalle.evidencias && registroDetalle.evidencias.length > 0 && (
            <div className="bg-white rounded-2xl p-5 border border-slate-100 shadow-sm">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">
                Fotografías ({registroDetalle.evidencias.length})
              </p>
              <div className="grid grid-cols-3 gap-2">
                {registroDetalle.evidencias.map((url, i) => {
                  const imgKey = `${registroDetalle.id}:${i}`;
                  const isFailed = !!failedImages[imgKey];
                  const retryAttempt = imageRetryCount[imgKey] || 0;
                  const imgSrc = retryAttempt > 0
                    ? `${url}${url.includes('?') ? '&' : '?'}retry=${retryAttempt}`
                    : url;

                  if (isFailed) {
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setFailedImages(prev => ({ ...prev, [imgKey]: false }));
                          setImageRetryCount(prev => ({ ...prev, [imgKey]: (prev[imgKey] || 0) + 1 }));
                        }}
                        className="w-full h-24 p-2 rounded-xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center gap-1 text-slate-500 active:scale-95 transition-transform"
                      >
                        <RefreshCw size={18} className="text-blue-500" />
                        <span className="text-[10px] font-bold leading-tight text-center">Reintentar foto</span>
                      </button>
                    );
                  }

                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setFotoSeleccionada(url)}
                      className="w-full h-24 p-0 border-0 rounded-xl overflow-hidden focus:outline-none active:scale-95 transition-transform bg-slate-100"
                    >
                      <img
                        src={imgSrc}
                        alt={`Evidencia ${i + 1}`}
                        loading="lazy"
                        onError={() => setFailedImages(prev => ({ ...prev, [imgKey]: true }))}
                        className="w-full h-full object-cover border border-slate-100"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
      
      {/* Visor de foto en pantalla completa */}
      {fotoSeleccionada && (
        <div className="fixed inset-0 z-[200] bg-black/90 flex flex-col animate-in fade-in duration-200">
          <div className="p-4 flex justify-end">
            <button 
              onClick={() => setFotoSeleccionada(null)} 
              className="p-3 bg-white/10 text-white rounded-full hover:bg-white/20 transition-colors"
            >
              <X size={24} />
            </button>
          </div>
          <div className="flex-1 flex items-center justify-center p-4">
            <img 
              src={fotoSeleccionada} 
              alt="Evidencia ampliada" 
              className="max-w-full max-h-[80dvh] object-contain rounded-lg"
            />
          </div>
        </div>
      )}
      </>
    );
  }


  // ─── RENDER: Formulario de registro ──────────────────────────────────────
  if (vista === 'formulario') {
    const modalContent = (
      <div className="fixed inset-0 z-[100] h-[100dvh] w-full flex flex-col bg-slate-50 animate-in slide-in-from-bottom-4 duration-300">
        <div className="bg-white p-4 flex items-center gap-4 shadow-sm border-b shrink-0">
          <button onClick={() => setVista('lista')} className="p-2 text-slate-500 hover:bg-slate-100 rounded-xl transition-all">
            <ArrowLeft size={24} />
          </button>
          <div>
            <h2 className="font-black text-slate-800 tracking-tight text-lg">Nuevo registro</h2>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Incidencias y Novedades</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-lg mx-auto w-full pb-8">

          {/* ── TIPO DE REGISTRO (eliminado, siempre es novedad) ── */}

          {/* ── CATEGORÍA — 3 secciones útiles ── */}
          <div className="space-y-3">
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Categoría *</label>

            {/* SECCIÓN: ACCESOS — Uso constante, botones grandes */}
            <div>
              <p className="text-[9px] font-black text-slate-400 uppercase tracking-[0.15em] mb-1.5 ml-0.5">Accesos</p>
              <div className="grid grid-cols-2 gap-2">
                {[{value: 'acceso_personas', label: 'Acceso Personas', icon: '🧍🏽'}, {value: 'acceso_vehiculos', label: 'Acceso Vehículos', icon: '🚗'}].map(cat => (
                  <button
                    key={cat.value}
                    onClick={() => setForm(f => ({ ...f, categoria: cat.value as RegistroCategoria }))}
                    className={`py-5 px-4 rounded-2xl border-2 flex flex-col items-center justify-center gap-1.5 transition-all active:scale-95 ${
                      form.categoria === cat.value
                        ? 'border-blue-500 bg-blue-50 shadow-md shadow-blue-100'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <span className="text-3xl">{cat.icon}</span>
                    <span className={`text-xs font-black leading-tight text-center ${
                      form.categoria === cat.value ? 'text-blue-700' : 'text-slate-600'
                    }`}>{cat.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* SECCIÓN: NOVEDADES — Uso ocasional */}
            <div>
              <p className="text-[9px] font-black text-slate-400 uppercase tracking-[0.15em] mb-1.5 ml-0.5">Novedades</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  {value: 'daño_desperfecto', label: 'Falla o Daños', icon: '🚧'},
                  {value: 'otro', label: 'Otro', icon: '📝'},
                ].map(cat => (
                  <button
                    key={cat.value}
                    onClick={() => setForm(f => ({ ...f, categoria: cat.value as RegistroCategoria }))}
                    className={`py-4 px-3 rounded-2xl border-2 flex flex-col items-center justify-center gap-1.5 transition-all active:scale-95 ${
                      form.categoria === cat.value
                        ? 'border-blue-500 bg-blue-50 shadow-md shadow-blue-100'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <span className="text-2xl">{cat.icon}</span>
                    <span className={`text-xs font-black leading-tight text-center ${
                      form.categoria === cat.value ? 'text-blue-700' : 'text-slate-600'
                    }`}>{cat.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* SECCIÓN: INCIDENTES — Uso crítico, fondo rojizo */}
            <div className="bg-red-50/60 border border-red-100 rounded-2xl p-3">
              <p className="text-[9px] font-black text-red-400 uppercase tracking-[0.15em] mb-2 ml-0.5">Incidentes</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setForm(f => ({ ...f, categoria: 'alarma' as RegistroCategoria }))}
                  className={`py-4 px-3 rounded-2xl border-2 flex flex-col items-center justify-center gap-1.5 transition-all active:scale-95 ${
                    form.categoria === 'alarma'
                      ? 'border-orange-500 bg-orange-50 shadow-md shadow-orange-100'
                      : 'border-red-200 bg-white'
                  }`}
                >
                  <span className="text-2xl">🚨</span>
                  <span className={`text-xs font-black text-center ${
                    form.categoria === 'alarma' ? 'text-orange-700' : 'text-slate-600'
                  }`}>Alarmas</span>
                </button>

                {/* SOS EMERGENCIA — Botón destacado */}
                <button
                  onClick={() => setForm(f => ({ ...f, categoria: 'emergencia' as RegistroCategoria, prioridad: 'critica' }))}
                  className={`py-4 px-3 rounded-2xl border-2 flex flex-col items-center justify-center gap-1.5 transition-all active:scale-95 font-black ${
                    form.categoria === 'emergencia'
                      ? 'border-red-600 bg-red-50 text-red-700 shadow-md shadow-red-200 scale-[1.02]'
                      : 'border-red-200 bg-white text-red-600 shadow-sm hover:bg-red-50'
                  }`}
                >
                  <span className="text-2xl">🆘</span>
                  <span className="text-xs font-black tracking-wider text-center">SOS Emergencia</span>
                </button>
              </div>
            </div>
          </div>

          {/* ── DESCRIPCIÓN ── */}
          <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Descripción *</label>
            <textarea
              value={form.descripcion}
              onChange={e => setForm(f => ({ ...f, descripcion: e.target.value }))}
              rows={4}
              placeholder="Describe qué ocurrió, dónde ocurrió y cualquier acción realizada."
              className="w-full px-4 py-3 bg-white border-2 border-slate-200 rounded-2xl focus:border-blue-500 outline-none transition-all font-medium text-slate-700 placeholder-slate-400 resize-none text-sm"
            />
            <div className="flex justify-between items-center px-1">
              <p className="text-[10px] text-slate-400 font-medium">Mínimo 10 caracteres</p>
              <p className={`text-[10px] font-bold ${form.descripcion.length < 10 ? 'text-red-400' : 'text-emerald-500'}`}>
                {form.descripcion.length} / 1000
              </p>
            </div>
          </div>

          {/* ── PRIORIDAD ── */}
          <div className="space-y-3">
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Prioridad</label>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(PRIORIDAD_CONFIG) as RegistroPrioridad[]).map(p => {
                const cfg = PRIORIDAD_CONFIG[p];
                return (
                  <button
                    key={p}
                    onClick={() => setForm(f => ({ ...f, prioridad: p }))}
                    className={`py-3 px-4 rounded-2xl border-2 font-black text-xs uppercase tracking-widest transition-all active:scale-95 ${form.prioridad === p ? `${cfg.bg} ${cfg.color} border-current` : 'bg-white border-slate-200 text-slate-500'}`}
                  >
                    {cfg.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── FOTOGRAFÍAS (opcional) ── */}
          <div className="space-y-3">
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
              Fotografías <span className="text-slate-300 font-normal">(opcional, máx. 3)</span>
            </label>

            {/* Previews */}
            {form.fotos.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                {form.fotos.map((src, i) => (
                  <div key={i} className="relative">
                    <img src={src} alt="" className="w-24 h-24 object-cover rounded-2xl border-2 border-slate-200" />
                    <button
                      onClick={() => handleEliminarFoto(i)}
                      className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center shadow-md active:scale-90 transition-all"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Botones de foto */}
            {form.fotos.length < 3 && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleAgregarFoto('camera')}
                  className="p-4 bg-white border-2 border-dashed border-slate-300 rounded-2xl flex flex-col items-center gap-2 active:scale-95 transition-all hover:border-blue-400 hover:bg-blue-50"
                >
                  <Camera size={22} className="text-slate-400" />
                  <span className="text-xs font-bold text-slate-500">Tomar foto</span>
                </button>
                <button
                  onClick={() => handleAgregarFoto('gallery')}
                  className="p-4 bg-white border-2 border-dashed border-slate-300 rounded-2xl flex flex-col items-center gap-2 active:scale-95 transition-all hover:border-blue-400 hover:bg-blue-50"
                >
                  <Image size={22} className="text-slate-400" />
                  <span className="text-xs font-bold text-slate-500">Desde galería</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ── BARRA INFERIOR ── */}
        <div className="shrink-0 p-6 bg-white border-t border-slate-100 shadow-[0_-8px_20px_-5px_rgba(0,0,0,0.1)] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
          {submitError && (
            <div className="mb-4 bg-red-50 border border-red-200 rounded-2xl p-4 flex gap-3 items-start">
              <AlertCircle size={20} className="text-red-500 shrink-0 mt-0.5" />
              <p className="text-sm font-bold text-red-700 leading-tight">{submitError}</p>
            </div>
          )}
          <button
            onClick={handleConfirmarRegistro}
            disabled={!formValido || submitting}
            className="w-full py-5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-[2rem] font-black uppercase tracking-widest shadow-xl shadow-emerald-200 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {submitting ? (
              <><Loader2 size={22} className="animate-spin" /> Guardando...</>
            ) : (
              <><CheckCircle size={22} /> Confirmar y registrar</>
            )}
          </button>
          {!formValido && (
            <p className="text-center text-[10px] text-slate-400 font-bold mt-2 uppercase tracking-widest">
              {form.categoria === '' ? 'Selecciona una categoría' : 'Descripción mínima: 10 caracteres'}
            </p>
          )}
        </div>
      </div>
    );

    if (typeof document !== 'undefined') {
      return createPortal(modalContent, document.body);
    }
    return null;
  }

  // ─── RENDER: Vista dedicada de Registros recientes de la sucursal ────────
  if (vista === 'registros') {
    const terminoBusqueda = busquedaRegistros.trim();
    const busquedaActiva = terminoBusqueda.length > 0;
    const baseLista =
      busquedaActiva && registrosBusqueda !== null && alcanceCargadoRef.current === alcanceBusqueda
        ? registrosBusqueda
        : registros;
    const terminoNorm = normalizeText(terminoBusqueda);
    const registrosVisibles = busquedaActiva
      ? baseLista.filter((reg) => {
          const catLabel = CATEGORIAS.find(c => c.value === reg.categoria)?.label || reg.categoria;
          return (
            normalizeText(reg.autorNombre || '').includes(terminoNorm) ||
            normalizeText(reg.descripcion || '').includes(terminoNorm) ||
            normalizeText(catLabel || '').includes(terminoNorm) ||
            normalizeText(reg.ubicacionInstalacion || '').includes(terminoNorm)
          );
        })
      : registros;
    const estaCargandoLista = loadingRegistros || (busquedaActiva && loadingBusqueda);

    return (
      <div className="flex flex-col min-h-screen bg-slate-50">
        {!connected && (
          <div className="bg-slate-800 text-amber-400 px-4 py-2 flex items-center justify-center gap-2 text-xs font-black uppercase tracking-widest sticky top-0 z-50">
            <WifiOff size={13} />
            Modo Offline — Mostrando información disponible
          </div>
        )}
        <div className="bg-white p-4 flex items-center gap-4 sticky top-0 z-30 shadow-sm border-b">
          <button
            onClick={() => setVista('lista')}
            className="p-2 text-slate-500 hover:bg-slate-100 rounded-xl transition-all"
          >
            <ArrowLeft size={24} />
          </button>
          <div className="flex-1 min-w-0">
            <h2 className="font-black text-slate-800 tracking-tight text-lg leading-tight">Registros de la sucursal</h2>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest truncate">
              {activeLog?.siteName || currentSite?.name || 'Mi sucursal'}
            </p>
          </div>
          <button
            onClick={() => {
              alcanceCargadoRef.current = null;
              void cargarRegistros();
              if (busquedaActiva) {
                void cargarUniversoBusqueda(alcanceBusqueda, true);
              }
            }}
            disabled={estaCargandoLista}
            title="Actualizar registros"
            className="p-2 text-slate-400 hover:text-blue-600 hover:bg-slate-100 rounded-xl transition-all shrink-0"
          >
            <RefreshCw size={18} className={estaCargandoLista ? 'animate-spin text-blue-500' : ''} />
          </button>
        </div>

        {/* Buscador por nombre o texto + selector de rango al buscar */}
        <div className="px-4 pt-3 space-y-2">
          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={busquedaRegistros}
              onChange={(e) => {
                const val = e.target.value;
                setBusquedaRegistros(val);
                if (!val.trim()) {
                  setAlcanceBusqueda('semana');
                }
              }}
              placeholder="Buscar por nombre o palabra clave..."
              className="w-full pl-10 pr-10 py-3 bg-white border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 placeholder:text-slate-400 shadow-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all"
            />
            {busquedaRegistros && (
              <button
                type="button"
                onClick={() => {
                  setBusquedaRegistros('');
                  setAlcanceBusqueda('semana');
                }}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X size={16} />
              </button>
            )}
          </div>

          {busquedaActiva && (
            <div className="flex items-center gap-2 animate-in fade-in duration-150">
              <button
                type="button"
                onClick={() => setAlcanceBusqueda('semana')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black tracking-wide transition-all border ${
                  alcanceBusqueda === 'semana'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                }`}
              >
                Última semana
              </button>
              <button
                type="button"
                onClick={() => setAlcanceBusqueda('mes')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black tracking-wide transition-all border ${
                  alcanceBusqueda === 'mes'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                }`}
              >
                Último mes
              </button>
            </div>
          )}
        </div>

        <div className="px-4 pb-28 space-y-3 mt-3">
          {estaCargandoLista && (
            <div className="flex items-center justify-center py-14">
              <Loader2 size={32} className="text-blue-500 animate-spin" />
            </div>
          )}

          {!estaCargandoLista && registrosVisibles.length === 0 && (
            <div className="bg-white rounded-[2rem] p-10 border border-slate-100 text-center space-y-4 shadow-sm mt-2">
              <div className="w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto">
                <FileText size={32} className="text-slate-400" />
              </div>
              <div>
                <p className="font-black text-slate-600 text-base">
                  {busquedaActiva ? 'Sin coincidencias' : 'Sin registros recientes'}
                </p>
                <p className="font-medium text-slate-400 text-sm mt-1 leading-relaxed">
                  {busquedaActiva
                    ? `No se encontraron registros para "${terminoBusqueda}" en ${alcanceBusqueda === 'mes' ? 'el último mes' : 'la última semana'}.`
                    : 'No hay novedades registradas recientemente en esta sucursal.'}
                </p>
                {busquedaActiva && alcanceBusqueda === 'semana' && (
                  <button
                    type="button"
                    onClick={() => setAlcanceBusqueda('mes')}
                    className="mt-4 px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-black uppercase tracking-wider transition-all"
                  >
                    Buscar en el último mes
                  </button>
                )}
              </div>
            </div>
          )}

          {!estaCargandoLista && registrosVisibles.map(reg => {
            const prio = PRIORIDAD_CONFIG[reg.prioridad];
            const catLabel = CATEGORIAS.find(c => c.value === reg.categoria)?.label || reg.categoria;
            const catIcon = CATEGORIAS.find(c => c.value === reg.categoria)?.icon || '📝';
            const esPropio = reg.autorUid === currentUser?.uid;
            const fechaHora = reg.fechaHoraDispositivo ? new Date(reg.fechaHoraDispositivo) : null;
            const diaSemanaRaw = fechaHora
              ? fechaHora.toLocaleDateString('es-CL', { weekday: 'long' })
              : '';
            const diaSemana = diaSemanaRaw
              ? diaSemanaRaw.charAt(0).toUpperCase() + diaSemanaRaw.slice(1)
              : '';
            const horaCorta = fechaHora
              ? fechaHora.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false })
              : '';
            const fechaCorta = fechaHora
              ? `${fechaHora.getDate()}/${fechaHora.getMonth() + 1}`
              : '';
            const tieneFotos = Array.isArray(reg.evidencias) && reg.evidencias.length > 0;

            return (
              <button
                key={reg.id}
                type="button"
                onClick={() => { setRegistroDetalle(reg); setVista('detalle'); }}
                className={`w-full rounded-2xl p-4 text-left transition-all active:scale-[0.99] shadow-sm hover:shadow-md ${
                  esPropio
                    ? 'bg-blue-50/70 border-2 border-blue-200'
                    : 'bg-white border border-slate-200/80'
                }`}
              >
                {/* Fila 1: Autor arriba izquierda + Día de la semana arriba derecha */}
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[11px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wide truncate max-w-[70%] ${
                    esPropio
                      ? 'bg-blue-600 text-white'
                      : reg.estado === 'en_revision'
                        ? 'bg-yellow-50 text-yellow-700 border border-yellow-200'
                        : reg.estado === 'resuelta'
                          ? 'bg-slate-100 text-slate-600 border border-slate-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                  }`}>
                    {esPropio ? `Tú · ${reg.autorNombre}` : reg.autorNombre}
                  </span>
                  {diaSemana && (
                    <span className="text-xs font-extrabold text-slate-700 shrink-0">
                      {diaSemana}
                    </span>
                  )}
                </div>

                {/* Fila 2: Tipo + Prioridad a la izquierda | Reloj + Hora + Fecha a la derecha */}
                <div className="flex items-center justify-between gap-2 mt-2">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0 ${
                      reg.tipoRegistro === 'incidencia' ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'
                    }`}>
                      {reg.tipoRegistro}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0 ${prio.bg} ${prio.color}`}>
                      {prio.label}
                    </span>
                    {(reg as any)._pendingSync && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-700 shrink-0 flex items-center gap-0.5">
                        <CloudOff size={10} /> pendiente
                      </span>
                    )}
                  </div>
                  {fechaHora && (
                    <div className="shrink-0 flex items-center gap-1 text-slate-500">
                      <Clock size={12} className="text-slate-400" />
                      <span className="text-xs font-black text-slate-600 tabular-nums">{horaCorta}</span>
                      <span className="text-xs font-bold text-slate-400">{fechaCorta}</span>
                    </div>
                  )}
                </div>

                {/* Fila 3: Categoría (+ ubicación si existe) */}
                <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-2.5 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-1.5">
                    <span className="text-base leading-none">{catIcon}</span>
                    <span className="text-sm font-black text-slate-800">{catLabel}</span>
                  </div>
                  {reg.ubicacionInstalacion && (
                    <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-0.5 bg-slate-100 px-2 py-0.5 rounded-full">
                      <MapPin size={10} className="text-slate-400" />
                      {reg.ubicacionInstalacion}
                    </span>
                  )}
                </div>

                {/* Fila 4: Descripción completa visible sin necesidad de cliquear */}
                <p className="mt-1.5 text-sm text-slate-700 font-medium leading-relaxed whitespace-pre-wrap break-words">
                  {reg.descripcion}
                </p>

                {/* Fila 5: Miniaturas de fotos (si adjuntó evidencias) */}
                {tieneFotos && (
                  <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      {reg.evidencias!.slice(0, 3).map((url, idx) => (
                        <img
                          key={idx}
                          src={url}
                          alt={`Evidencia ${idx + 1}`}
                          loading="lazy"
                          className="w-11 h-11 rounded-lg object-cover border border-slate-200 bg-slate-100"
                        />
                      ))}
                    </div>
                    <span className="text-[11px] font-bold text-blue-600 flex items-center gap-1 ml-auto">
                      <Image size={13} />
                      {reg.evidencias!.length} foto{reg.evidencias!.length !== 1 ? 's' : ''}
                    </span>
                  </div>
                )}
              </button>
            );
          })}

          {!estaCargandoLista && registrosVisibles.length > 0 && (
            <p className="text-center text-[10px] text-slate-300 font-bold uppercase tracking-widest pt-4 pb-2">
              Libro de Novedades — {activeLog?.siteName || currentSite?.name || 'Sucursal'}
            </p>
          )}
        </div>
      </div>
    );
  }

  // ─── RENDER: Pantalla principal ligera (Libro de Novedades) ──────────────
  return (
    <div className="flex flex-col min-h-screen bg-slate-50">
      {/* Banner Offline */}
      {!connected && (
        <div className="bg-slate-800 text-amber-400 px-4 py-2 flex items-center justify-center gap-2 text-xs font-black uppercase tracking-widest sticky top-0 z-50">
          <WifiOff size={13} />
          Modo Offline — Los registros se sincronizarán al recuperar señal
        </div>
      )}
      {isSyncing && connected && (
        <div className="bg-blue-600 text-white px-4 py-2 flex items-center justify-center gap-2 text-xs font-black uppercase tracking-widest sticky top-0 z-50">
          <RefreshCw size={13} className="animate-spin" />
          Sincronizando registros pendientes...
        </div>
      )}
      {/* Header */}
      <div className="bg-white p-4 flex items-center gap-4 sticky top-0 z-30 shadow-sm border-b">
        <button onClick={onBack} className="p-2 text-slate-500 hover:bg-slate-100 rounded-xl transition-all">
          <ArrowLeft size={24} />
        </button>
        <div className="flex-1 min-w-0">
          <h2 className="font-black text-slate-800 tracking-tight text-lg leading-tight">Libro de Novedades</h2>
          <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest truncate">
            {activeLog?.siteName || currentSite?.name || 'Mi sucursal'}
          </p>
        </div>
        {pendingCount > 0 && (
          <span className="px-2.5 py-1 bg-amber-100 text-amber-700 rounded-full text-[9px] font-black uppercase tracking-widest shrink-0">
            {pendingCount} pendiente{pendingCount !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {/* Banner informativo de la sucursal */}
      <div className="mx-4 mt-4 bg-gradient-to-r from-blue-600 to-blue-700 rounded-2xl p-4 flex items-center gap-3 shadow-md shadow-blue-100">
        <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center shrink-0">
          <MapPin size={20} className="text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[10px] font-black text-blue-200 uppercase tracking-widest">Sucursal activa — registros compartidos</p>
          <p className="font-black text-white text-sm truncate">{activeLog?.siteName || currentSite?.name || 'Sin asignación'}</p>
        </div>
      </div>

      {/* Acciones principales */}
      <div className="px-4 mt-3 space-y-3">
        <button
          onClick={handleNuevoRegistro}
          className="w-full py-5 bg-amber-500 hover:bg-amber-600 text-white rounded-[2rem] shadow-xl shadow-amber-200 flex items-center justify-center gap-3 transition-all active:scale-95 border-b-8 border-amber-700 relative overflow-hidden"
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-white/10 rounded-full -mr-12 -mt-12 blur-xl pointer-events-none" />
          <Plus size={26} />
          <span className="text-lg font-black tracking-wider uppercase">Registrar novedad</span>
        </button>

        <button
          onClick={handleAbrirRegistros}
          className="w-full py-4 px-5 bg-white hover:bg-slate-50 text-slate-800 rounded-[1.5rem] border-2 border-slate-200 hover:border-blue-300 shadow-sm flex items-center justify-between gap-3 transition-all active:scale-[0.98]"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center shrink-0">
              <BookOpen size={20} />
            </div>
            <div className="text-left">
              <p className="text-sm font-black tracking-wide uppercase text-slate-800">Ver registros</p>
              <p className="text-[11px] font-medium text-slate-400">Consultar novedades de la sucursal</p>
            </div>
          </div>
          <ChevronRight size={20} className="text-slate-400 shrink-0" />
        </button>
      </div>

      {/* SECCIÓN: Novedades Pendientes */}
      <div className="pb-24">
        {currentUser && employee && sucursalActiva && (
          <NovedadesPendientes
            sucursalId={sucursalActiva}
            sucursalNombre={activeLog?.siteName || currentSite?.name}
            usuario={{
              uid: currentUser.uid,
              nombre: `${employee.firstName} ${employee.lastNamePaterno}`,
              rol: currentUser.role || 'worker',
            }}
          />
        )}
      </div>
    </div>
  );
};

export default IncidenciasPage;

