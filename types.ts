
export type Role = 'admin' | 'supervisor' | 'worker' | 'mandante' | 'jefe_operaciones' | 'rrhh';
export type EstadoOperativoColaborador = 'en_servicio' | 'reserva' | 'inactivo' | 'por_revisar';
export type MandanteViewMode = 'auto' | 'con_rondas' | 'sin_rondas';

export interface User {
  uid: string;
  email: string | null;
  role: Role;
}

export interface HorarioFuncionamiento {
  inicio: string;  // Formato "HH:mm" (ej: "07:30")
  termino: string; // Formato "HH:mm" (ej: "19:30")
}

export const DEFAULT_SITE_HORARIO: HorarioFuncionamiento = {
  inicio: '07:30',
  termino: '19:30',
};

export interface Site {
  id: number;
  name: string; // Corresponde a "Obra o Faena"
  address: string; // Corresponde a "Direccion"
  empresa?: string; // Corresponde a "Empresa"
  rutEmpresa?: string; // Corresponde a "Rut E°"
  active: boolean;
  rondasEnabled?: boolean; // Contextual Feature Toggle for Guard Rounds
  cargosFijos?: string[]; // Listado de cargos fijos / equipamiento base de la sucursal (ej: ['Chaleco Anticorte'])
  horario?: HorarioFuncionamiento; // Horario de funcionamiento de la sucursal (por defecto: 07:30 a 19:30)
  ordenPersonal?: string[]; // IDs de colaboradores en el orden visual elegido en Gestión de Turnos (opcional, retrocompatible)
}

export interface Employee {
  id: string; // Ahora es string (Firebase UID)
  firstName: string;
  lastNamePaterno: string;
  lastNameMaterno?: string;
  rut: string;
  rutNormalized?: string;
  email: string; // Obligatorio para Auth
  phone?: string;
  cargo: string;
  role: Role; // Rol para permisos

  // Datos Personales Extendidos
  fechaNacimiento?: string; // ISO Date string
  nacionalidad?: string;
  direccion?: string;
  estadoCivil?: string; // Soltero, Casado, Viudo, Divorciado
  sexo?: string; // Masculino, Femenino
  salud?: string; // Fonasa, Isapre X
  afp?: string; // Modelo, Habitat, etc.

  // Datos Laborales
  sueldoLiquido?: number; // Nuevo campo
  fechaVencimientoOS10?: string; // ISO Date string
  fechaInicioContrato?: string; // ISO Date string
  tipoContrato?: 'Plazo Fijo' | 'Indefinido' | 'Obra y Faena';
  fechaTerminoContrato?: string; // ISO Date string
  isActive: boolean;
  currentSiteId?: number;
  estadoOperativo?: EstadoOperativoColaborador; // 'en_servicio' | 'reserva' | 'inactivo' | 'por_revisar'
  notaDesvinculacion?: string; // Nota o motivo de desvinculación registrada desde RRHH
  fechaDesvinculacion?: string; // YYYY-MM-DD fecha de término / desvinculación
  dropboxUrl?: string; // Enlace a carpeta o documento en Dropbox u otro repositorio externo

  // Tallas y Equipo (EPP)
  tallePantalon?: string;
  talleCamisa?: string;
  talleChaqueta?: string;
  tallePolar?: string;
  talleGeologo?: string;
  talleCalzado?: string;

  // Otros
  codigo?: string; // Código interno/empresa
  bancoInfo?: string;
  contactoFamiliar?: string;
  tempPasswordLog?: string; // Nuevo campo para auditoría de contraseña temporal
  fcmTokens?: string[]; // Para notificaciones push
  forceLogout?: boolean; // Para cerrar sesión remota
  lastForceLogout?: string; // ISO timestamp
  assignedSites?: number[]; // IDs of sites assigned to a supervisor o mandante
  mandanteViewMode?: MandanteViewMode; // Preferencia de panel en Portal Mandante ('auto' | 'con_rondas' | 'sin_rondas')
  signatureUrl?: string | null; // Base64 data URL representing the signature
  signatureUpdatedAt?: string | null; // ISO timestamp of when signature was registered/updated
}

export interface AttendanceLog {
  id: string;
  employeeId: string;
  employeeName: string;
  rut: string;
  timestamp: string;
  type: 'check_in' | 'check_out';
  locationLat?: number | null;
  locationLng?: number | null;
  siteId?: number | string | null;
  siteName: string;
  photoUrl?: string;
  isManual?: boolean;
  status?: 'active' | 'completed';
  startTime?: string | null;
  endTime?: string | null;
  createdBy?: string;
  systemNote?: string;
  shiftId?: string;
  // Campos para el flujo de inicio/cierre de turno
  turnoProgramadoInicio?: string;   // "07:30" o "19:30"
  turnoProgramadoTermino?: string;  // "19:30" o "07:30"
  turnoProgramadoStatus?: 'programado' | 'noche' | 'descanso';
  horaSalidaReal?: string;          // ISO timestamp de salida real
  tipoCierre?: 'MANUAL' | 'AUTOMATICO' | 'AUTOMATICO_POR_NUEVA_ENTRADA';
  estado?: 'ABIERTO' | 'CERRADO';
  detalle?: 'APP MOVIL' | 'REGISTRO MANUAL' | 'cierre forzado' | 'cierre por Admin';
  // Fase 5: Shadow Mode para TurnoProgramado
  turnoProgramadoId?: string | null;
  correlationId?: string;
  localDate?: string;
  shadowDiagnostico?: string;
}

export interface Document {
  id: number;
  employeeId: string; // Cambiado a string
  type: 'Contrato' | 'OS10' | 'EPP' | 'Foto' | 'Otro';
  fileName: string;
  uploadDate: string;
}

export interface DigitalDocument {
  id: string;
  title: string;
  /** Nombre exacto del archivo PDF original subido (para preservarlo al descargar como "... Firmado.pdf"). */
  originalFileName?: string;
  type: string;
  assignedTo: string;
  /** Sucursal/instalación al momento de la asignación (con fallback a la sucursal del trabajador en docs antiguos). */
  siteId?: string | number;
  siteName?: string;
  status: 'pending' | 'signed';
  originalUrl: string;
  signedUrl?: string;
  /** Path interno en Firebase Storage del PDF firmado (ej. "signed_docs/signed_digdoc_123.pdf").
   *  Lo guarda el cliente al firmar; lo usa la Cloud Function para calcular el SHA-256. */
  signedStoragePath?: string;
  /** ID público de validación generado por la Cloud Function (ej. "ASP-8F4K29A1B2C3D4E5").
   *  Nunca lo escribe el cliente. Protegido por Firestore Rules. */
  validationId?: string;
  createdAt: string;
  signedAt?: string;
  /** Marca administrativa de descarga del documento firmado (distingue "Nuevo firmado" vs "Descargado"). */
  downloadedByAdminAt?: string;
  downloadedByAdminUid?: string;
  signatureConfig?: {
    page: 'last' | 'specific';
    pageNumber?: number;
    position: 'left' | 'center' | 'right';
  };
  metadata?: {
    ip?: string;
    userAgent?: string;
    signerName?: string;
    rut?: string;
    sigId?: string; // ID de firma impreso en el documento (ej. SIG-...)
    [key: string]: any;
  };
  /** Metadatos de integridad SHA-256. Solo los escribe la Cloud Function.
   *  El cliente no puede modificar estos campos (protegidos por Firestore Rules). */
  integridad?: {
    algoritmo: 'SHA-256';
    hash: string;
    hashGeneradoAt: string; // ISO string (serverTimestamp serializado)
    estado: 'VALIDO' | 'NO_VERIFICADO';
  };
}


export interface ComparisonRecord {
  id: number;
  timestamp: string;
  periodo: string;
  data: {
    rut: string;
    name: string;
    inF30: boolean;
  }[];
}

export interface DailyPayment {
  id: string;
  workerName: string;
  workerId?: string;
  amount: number;
  siteId: number | string; // Supporting both for flexibility, though Site uses number
  siteName: string;
  description: string;
  status: 'PENDING' | 'PAID';
  createdAt: string;
  paidAt?: string;
  paidBy?: string; // Admin who marked as paid
  monthPeriod: string; // YYYY-MM format to group reports
  shiftDate?: string; // Fecha del turno (YYYY-MM-DD)
  paymentDate?: string; // Fecha del pago (YYYY-MM-DD)
  isNightShift?: boolean; // Turno nocturno
  createdBy?: string;
  createdByName?: string;
}

export interface AppNotification {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning' | 'coming-soon';
}

export interface AppConfirmation {
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel?: () => void;
  type?: 'alert' | 'confirm';
}

export interface ContractRecord {
  id: string;
  timestamp: string;
  workerName: string;
  siteName: string;
  downloadUrl: string;
  fechaInicio?: string;
  fechaTermino?: string;
}

export interface Advance {
  id: string;
  workerId: string;
  workerName: string;
  amount: number;
  siteId: number | string;
  siteName: string;
  status: 'PENDING' | 'PAID';
  createdAt: string;
  createdBy: string; // UID
  createdByName: string; // Nombre del responsable
  paymentDate: string; // Siempre el 15 del mes
  monthPeriod: string; // YYYY-MM
}

export interface ChecklistItem {
  id: string;
  question: string;
  type: 'binary' | 'text' | 'photo'; // Sí/No, Comentario, Foto
  value?: any;
}

export interface SupervisorTask {
  id: string;
  supervisorId: string;
  supervisorName: string;
  siteId: string | number;
  siteName: string;
  checklistType: string;
  items: ChecklistItem[];
  status: 'PENDING' | 'COMPLETED';
  createdAt: string;
  completedAt?: string;
  observations?: string;
  createdBy: string;
}

export interface ChecklistTemplate {
  id: string;
  title: string;
  items: Omit<ChecklistItem, 'value'>[];
  createdAt: string;
}

export interface ResignationRequest {
  id: string;
  workerId: string;
  workerName: string;
  resignationDate: string; // Fecha en que el trabajador presenta su renuncia
  effectiveDate: string; // Fecha motivo
  reason: string;
  observations?: string;
  attachments?: string[]; // URLs o String Base64
  status: 'NEW' | 'REQUESTED_TO_ACCOUNTANT' | 'ENTERED_TO_DT' | 'REJECTED_BY_DT';
  createdAt: string;
  supervisorId: string;
  supervisorName: string;
}

export interface RecurringSupervisorTask {
  id: string;
  supervisorId: string;
  supervisorName: string;
  siteId: string | number;
  siteName: string;
  checklistType: string; // Template title
  frequency: 'DIARIO' | 'SEMANAL' | 'MENSUAL';
  active: boolean;
  createdAt: string;
  lastGeneratedAt?: string;
}

export interface SupervisorSubTask {
  id: string;
  supervisorId: string;
  supervisorName: string;
  title: string;
  description?: string;
  status: 'DONE' | 'NOT_DONE';
  createdAt: string;
  dueDate?: string;
}

export interface BoardNote {
  id: string;
  title: string;
  content: string;
  checklist: { id: string; text: string; completed: boolean }[];
  color?: string;
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  createdByName: string;
  dueDate?: string;
  completed?: boolean;
}

export interface RoundEvidence {
  timestamp: string;
  lat: number;
  lng: number;
  photoUrl: string;
}

export interface GuardRound {
  id: string;
  workerId: string;
  workerName: string;
  siteId: string | number;
  siteName: string;
  startTime: string;
  endTime?: string;
  startLocation: { lat: number; lng: number; accuracy?: number };
  endLocation?: { lat: number; lng: number; accuracy?: number };
  status: 'IN_PROGRESS' | 'COMPLETED';
  path?: {
    lat: number | null;
    lng: number | null;
    timestamp: string;
    accuracy?: number;
    location_source?: 'GPS_OK' | 'GPS_SIGNAL_LOST_TECHNICAL' | 'GPS_SABOTEADO';
  }[];
  evidences?: RoundEvidence[];
  result?: 'SIN_NOVEDAD' | 'CON_NOVEDAD' | 'SOSPECHA';
  notes?: string;
  /** Resumen de la última gestión operacional del supervisor (independiente del resultado/estado original) */
  gestionSupervisor?: GestionSupervisorResumen;
}

export interface LoanInstallment {
  month: string; // YYYY-MM
  amount: number;
  isPaid: boolean;
  paidAt?: string;
}

export interface Loan {
  id: string;
  workerId: string;
  workerName: string;
  workerRut: string;
  amount: number;
  installmentsCount: number;
  firstPaymentDate: string; // ISO date string (YYYY-MM-DD)
  status: 'PENDING' | 'PAID' | 'PARTIAL';
  installments: LoanInstallment[];
  pdfUrl?: string;
  notes?: string; // Información adicional o comentarios del préstamo
  createdAt: string;
  createdBy: string;
}

export interface Reminder {
  id: string;
  text: string;
  description?: string;
  dueDate: any; // Firestore Timestamp
  completed: boolean;
  userId: string;
  createdAt: any; // Firestore Timestamp
}

export interface SolicitudTurno {
  id: string;
  id_sucursal: number | string;
  sucursal_nombre: string;
  horario_inicio: string;   // "{primerDia}T{horaEntrada}" — inicio del primer día
  horario_fin: string;      // "{últimoDía}T{horaSalida}"  — fin del último día
  hora_entrada?: string;    // "07:30" — hora de entrada diaria (para períodos multi-día)
  hora_salida?: string;     // "19:00" — hora de salida diaria (para períodos multi-día)
  monto: number;            // monto por día
  estado: 'disponible' | 'asignado' | 'completado' | 'cancelado';
  guardias_permitidos: string[]; // Array of allowed guard UIDs
  id_colaborador_asignado?: string;
  nombre_colaborador_asignado?: string;
  notas?: string;
  creado_por: string;
  fecha_creacion: string;
  fecha_asignacion?: string;
  fecha_cancelacion?: string;
}

export interface Vacation {
  id: string;
  employeeId: string;
  sucursalId: string | number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  days: number;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'completed';
  notes?: string;
  createdBy: string;
  approvedBy?: string;
  createdAt: string; // ISO String
  updatedAt: string; // ISO String
  approvedAt?: string; // ISO String
  source: string;
  schemaVersion: 2;
}

// ─── Novedades (Libro de Novedades) ──────────────────────────────────────────
export type NovedadTipo = 'ronda' | 'incidente' | 'alerta' | 'novedad' | 'otro';
export type NovedadEstado = 'activo' | 'resuelto' | 'pendiente';
export type NovedadResultado = 'SIN_NOVEDAD' | 'CON_NOVEDAD' | 'SOSPECHA';

export interface Novedad {
  id: string;
  siteId: number | string;
  sucursalName: string;
  tipo: NovedadTipo;
  descripcion: string;
  guardId: string;
  guardName: string;
  timestamp: string; // ISO string
  estado: NovedadEstado;
  resultado?: NovedadResultado;
  roundId?: string; // Reference to guardRound if auto-generated from round
  evidencias?: string[]; // URLs of photos if any
  createdAt: string; // ISO string
  /** Resumen de la última gestión operacional del supervisor (independiente del estado original) */
  gestionSupervisor?: GestionSupervisorResumen;
}

// ─── Registro de Incidencias y Novedades (GG.SS.) ────────────────────────────
// Interfaz enriquecida para el módulo de registro manual del guardia.
// Compatible con la colección `novedades` existente — los registros viejos no se alteran.

export type RegistroTipo = 'novedad' | 'incidencia';

export type RegistroCategoria =
  | 'acceso_personas'
  | 'acceso_vehiculos'
  | 'infraestructura'
  | 'seguridad'
  | 'alarma'
  | 'persona_sospechosa'
  | 'objeto_encontrado'
  | 'daño_desperfecto'
  | 'emergencia'
  | 'entrega_recepcion_turno'
  | 'requiere_seguimiento'
  | 'otro';

export type RegistroPrioridad = 'informativa' | 'media' | 'alta' | 'critica';

export type RegistroEstado = 'registrada' | 'en_revision' | 'resuelta' | 'rectificada';

// ─── Seguimiento de Novedades ─────────────────────────────────────────────────
// Subcolección: novedades/{novedadId}/seguimientos/{seguimientoId}
// Solo roles internos (admin, supervisor, jefe_operaciones, worker) pueden leer/escribir.
// El Mandante NUNCA accede a esta subcolección.

export type SeguimientoTipo =
  | 'inicio'        // Primer mensaje que abre el hilo (enviado por admin/supervisor)
  | 'seguimiento'   // Actualización intermedia del hilo
  | 'resolucion';   // Mensaje de cierre — marca la novedad como 'resuelta'

export interface SeguimientoNovedad {
  id: string;
  novedadId: string;       // ID del documento padre en la colección novedades

  // Actor del seguimiento
  usuarioId: string;       // UID del autor del mensaje
  usuarioNombre: string;   // Nombre completo
  rol: string;             // 'worker' | 'admin' | 'supervisor' | 'jefe_operaciones'

  // Contenido
  mensaje: string;
  tipo: SeguimientoTipo;

  // Tiempos
  fecha: any;              // serverTimestamp() de Firestore
  fechaStr: string;        // ISO string del dispositivo (referencia de auditoría)

  // Evidencia opcional (foto adicional para el seguimiento)
  fotoUrl?: string;        // URL pública en Firebase Storage
  fotoPath?: string;       // Path en Storage (para posible borrado futuro)

  // Estado de lectura por parte del guardia (solo visible para administración)
  leidoPorGuardia?: boolean;
  leidoEn?: any;           // Firestore Timestamp o ISO string
  leidoPorNombre?: string;
  leidoPorUid?: string;
}

export interface RegistroNovedadGPS {
  lat: number;
  lng: number;
  accuracy?: number;
  capturedAt?: string; // ISO string
}

export interface RegistroNovedad {
  id: string;

  // Identificación operacional
  sucursalId: string | number;
  sucursalNombre: string;
  turnoId?: string;           // ID del check_in activo
  fechaOperacional: string;   // YYYY-MM-DD (respeta turno nocturno)

  // Clasificación del evento
  tipoRegistro: RegistroTipo;
  categoria: RegistroCategoria;
  titulo?: string;
  descripcion: string;
  ubicacionInstalacion?: string; // Ej: "Acceso principal", "Bodega"
  prioridad: RegistroPrioridad;

  // Autor (todos auto-completados desde sesión)
  autorUid: string;
  colaboradorId: string;
  autorNombre: string;
  autorRol: string;

  // Tiempos
  fechaHoraServidor: any;       // serverTimestamp() de Firestore
  fechaHoraDispositivo?: string; // ISO string, referencia de auditoría
  zonaHoraria: string;           // 'America/Santiago'

  // Evidencias multimedia
  evidencias?: string[];         // URLs de Firebase Storage (máx. 3)

  // Geolocalización opcional
  ubicacionGps?: RegistroNovedadGPS;

  // Estado del registro
  // 'registrada'  → recién ingresada, sin acción de seguimiento
  // 'en_revision' → existe un hilo activo de seguimiento abierto
  // 'resuelta'    → seguimiento cerrado exitosamente
  // 'rectificada' → dato corregido
  estado: RegistroEstado;

  // Visibilidad para el Mandante (calculada automáticamente)
  visibleParaMandante: boolean;

  // ─── Seguimiento (campos opcionales — solo presentes si la novedad tiene hilo) ───
  // Todos los campos son opcionales para mantener compatibilidad con registros existentes.
  // Solo se escriben cuando se crea o actualiza un seguimiento.
  requiereSeguimiento?: boolean;       // true = hilo activo abierto por admin/supervisor
  ultimoSeguimientoEn?: any;           // serverTimestamp() del último mensaje
  ultimoSeguimientoMsg?: string;       // Snippet del último mensaje (máx. 120 chars)
  ultimoSeguimientoPor?: string;       // Nombre del último actor en el hilo
  cantidadSeguimientos?: number;       // Contador de mensajes en la subcolección
  fechaResolucion?: string;            // ISO — cuándo se marcó 'resuelta'
  resueltoPorNombre?: string;          // Nombre de quien cerró el seguimiento
  notaResolucion?: string;             // Mensaje de cierre (snippet)
  
  // Recibos de lectura y unread counts
  unreadAdminCount?: number;
  unreadWorkerCount?: number;
  readByAdminEn?: any;
  readByAdminPor?: string;
  readByWorkerEn?: any;
  readByWorkerPor?: string;

  // Metadatos Firestore
  creadoEn: any;       // serverTimestamp()
  actualizadoEn?: any; // serverTimestamp() al editar

  /** Resumen de la última gestión operacional del supervisor (independiente del estado/seguimiento original) */
  gestionSupervisor?: GestionSupervisorResumen;
}

// ─── Gestión Operacional del Supervisor (Rondas y Novedades) ──────────────────
// Subcolecciones independientes e inmutables:
//   - Rondas/{roundId}/historialGestion/{gestionId}
//   - novedades/{novedadId}/historialGestion/{gestionId}
// En el documento padre solo se almacena el resumen `gestionSupervisor`.
export type EstadoSolucionSupervisor = 'si' | 'no' | 'pendiente';

export type TipoRegistroGestionSupervisor = 'gestion_supervisor' | 'consulta_admin';

export interface ConsultaAdminResumen {
  mensaje: string;
  adminUid: string;
  adminNombre: string;
  fechaISO: string;
  pendienteRespuesta: boolean;
}

export interface GestionSupervisorEntry {
  id: string;
  origenTipo: 'ronda' | 'novedad';
  origenId: string;
  siteId: string | number;
  siteName?: string;
  tipoRegistro?: TipoRegistroGestionSupervisor;
  fueSolucionado: EstadoSolucionSupervisor;
  medidasTomadas: string;
  observaciones?: string;
  motivoNoSolucionado?: string;
  requiereIntervencionJefatura?: boolean;
  supervisorUid: string;
  supervisorNombre: string;
  fechaGestion: any;          // serverTimestamp() oficial de Firestore
  fechaGestionISO?: string;   // ISO derivado para visualización en cliente
}

export interface GestionSupervisorResumen {
  ultimaGestionId: string;
  tipoRegistro?: TipoRegistroGestionSupervisor;
  fueSolucionado: EstadoSolucionSupervisor;
  medidasTomadas: string;
  observaciones?: string;
  motivoNoSolucionado?: string;
  requiereIntervencionJefatura?: boolean;
  supervisorUid: string;
  supervisorNombre: string;
  ultimoSupervisorUid?: string;
  ultimoSupervisorNombre?: string;
  fechaGestion: any;          // serverTimestamp() oficial de Firestore
  fechaGestionISO?: string;   // ISO derivado para visualización en cliente
  fechaUltimaGestionSupervisorISO?: string;
  consultaAdmin?: ConsultaAdminResumen | null;
  totalGestiones?: number;
}

// ─── Plantillas de Firma ──────────────────────────────────────────────────────
// Configuración reutilizable para posicionar la firma en un PDF.
// El admin crea plantillas por tipo de documento para no configurar manualmente cada vez.

export interface SignatureTemplate {
  id: string;
  nombre: string;          // Ej: "Contrato Estándar", "EPP Faena Norte"
  docType: string;         // "Contrato" | "EPP" | "ODI" | "Anexo" | "Otro"
  pageType: 'last' | 'specific'; // Última hoja o página específica
  pageNumber?: number;     // Solo si pageType === 'specific'
  position?: 'left' | 'center' | 'right'; // Posición horizontal (Legacy)
  posicionX?: number;      // Posición horizontal (px PDF)
  posicionY: number;       // Distancia desde el fondo de la página (px PDF)
  pageWidth?: number;      // Ancho de hoja de referencia en pt PDF (ej. 612 Carta, 595 A4)
  pageHeight?: number;     // Alto de hoja de referencia en pt PDF (ej. 792 Carta, 842 A4)
  creadoEn: string;        // ISO timestamp
  actualizadoEn?: string;  // ISO timestamp
}

// ─── Biblioteca Corporativa ──────────────────────────────────────────────────
export interface CompanyDocument {
  id: string;
  name: string;            // Ej: "Reglamento Interno"
  description?: string;    // Ej: "Versión 2026 actualizada"
  url: string;             // Firebase Storage URL
  uploadedBy: string;      // Nombre/Rol del admin que lo subió
  createdAt: string;       // ISO timestamp
}

// ─── Sistema de Plantillas Documentales ──────────────────────────────────────
// NUEVO: Plantillas dinámicas que generan instancias de documentos asignados.
// Estas plantillas se guardan en la colección 'document_templates'.
// Los documentos generados se insertan en la colección 'documents' existente.

export type TipoBloqueTemplate =
    | 'titulo'
    | 'subtitulo'
    | 'texto'
    | 'imagen'
    | 'campo_automatico'
    | 'campo_manual'
    | 'firma'
    | 'fecha'
    | 'checkbox'
    | 'tabla'
    | 'linea'
    | 'espaciador'
    | 'encabezado_iso'
    | 'corte'
    | 'checklist_2col'
    | 'dotacion_personal';

export interface TemplateBloque {
  id: string;                          // UUID local único por bloque
  tipo: TipoBloqueTemplate;
  orden: number;                       // Posición en el canvas A4
  // ── Contenido ──
  contenido?: string;                  // Texto libre o clave de campo ('trabajador.nombre')
  label?: string;                      // Etiqueta visible del campo
  etiquetaCampo?: string;              // Nombre del campo manual (ej: 'Talla Zapato')
  requerido?: boolean;                 // Si el campo manual es obligatorio
  // ── Tabla ──
  columnas?: string[];
  filas?: string[][];
  /** Para checklist_2col: array de { label, claveTalla? } agrupados en 2 col */
  filas_epp?: { label: string; claveTalla?: string }[];
  /** Para dotacion_personal: array de { label, claveTalla? } */
  filas_dotacion?: { label: string; claveTalla?: string }[];
  /** Para checklist_2col: set de índices de ítems marcados por el admin al asignar */
  eppSeleccionados?: number[];
  /** Para dotacion_personal: set de índices de ropa marcados por el admin al asignar */
  dotacionSeleccionados?: number[];
    // 🖼️ Imagen 🖼️
    imageUrl?: string;
    imageWidth?: number;                 // Ancho de la imagen (pt)
    // 🏢 Encabezado ISO 🏢
    tituloSistema?: string;
    tituloDocumento?: string;
    codigoDocumento?: string;
    versionDocumento?: string;
    // ── Estilos ──
  negrita?: boolean;
  cursiva?: boolean;
  alineacion?: 'left' | 'center' | 'right' | 'justify';
  fontSize?: number;
  altura?: number;                     // Para espaciadores (px)
}

export interface DocumentTemplate {
  id: string;
  nombre: string;                      // "Reglamento Interno", "Entrega EPP"
  tipo: string;                        // "Contrato" | "EPP" | "ODI" | "Otro"
  version: number;                     // Entero positivo: 1, 2, 3...
  estado: 'activo' | 'borrador' | 'archivado';
  bloques: TemplateBloque[];
  // Configuración de firma (reutiliza patrón de SignatureTemplate existente)
  firmaConfig?: {
    pageType: 'last' | 'specific';
    pageNumber?: number;
    posicionX: number;
    posicionY: number;
  };
  creadoEn: string;                    // ISO timestamp
  actualizadoEn?: string;
  creadoPor: string;                   // UID del admin
}

export type { 
  Contrato, 
  EstadoContrato, 
  EstadoDocumental, 
  OrigenRegistroContrato, 
  EstadoConciliacionContrato 
} from './types/phase1';

