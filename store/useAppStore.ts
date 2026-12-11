
import { SyncQueueService } from '../lib/SyncQueueService';
import { STORAGE_CACHE_METADATA } from '../lib/imageUtils';
import { Network } from '@capacitor/network';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { User, Role, Employee, Site, AttendanceLog, Document, DigitalDocument, ComparisonRecord, DailyPayment, AppNotification, AppConfirmation, ContractRecord, Advance, SupervisorTask, ChecklistTemplate, ResignationRequest, RecurringSupervisorTask, SupervisorSubTask, BoardNote, GuardRound, Loan, Vacation, Novedad, RegistroNovedad, SignatureTemplate, DocumentTemplate } from '../types';
import { Contrato } from '../types/phase1';
import { db, auth, secondaryAuth, storage, functions } from '../lib/firebase';
import { httpsCallable } from 'firebase/functions';
import { ref, uploadBytes, getDownloadURL, uploadString } from 'firebase/storage';
import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithCustomToken
} from 'firebase/auth';
import {
  collection,
  getDocs,
  doc,
  updateDoc,
  deleteDoc,
  setDoc,
  writeBatch,
  getDoc,
  query,
  where,
  orderBy,
  documentId,
  limit,
  onSnapshot,
  Timestamp,
  QuerySnapshot,
  DocumentData,
  arrayUnion,
  runTransaction,
  serverTimestamp,
  deleteField
} from 'firebase/firestore';
import { normalizeRut } from '../lib/rutUtils';
import {
  hasActivePrimaryContract,
  isPartTimeContractType,
  shouldSupersedeContract
} from '../lib/phase3/contratosService';

interface AppState {
  currentUser: User | null;
  employees: Employee[];
  sites: Site[];
  attendanceLogs: AttendanceLog[];
  documents: Document[];
  f30History: ComparisonRecord[];
  contractHistory: ContractRecord[];
  contratos: Contrato[]; // Fase 3
  dailyPayments: DailyPayment[]; // NEW
  advances: Advance[];
  notifications: AppNotification[];
  confirmation: AppConfirmation | null;
  isLoading: boolean;
  lastFetchTimestamp: number | null;
  authInitialized: boolean;
  supervisorTasks: SupervisorTask[];
  checklistTemplates: ChecklistTemplate[];
  resignationRequests: ResignationRequest[];
  recurringSupervisorTasks: RecurringSupervisorTask[];
  supervisorSubTasks: SupervisorSubTask[];
  boardNotes: BoardNote[];
  loans: Loan[];
  digitalDocuments: DigitalDocument[];
  vacations: Vacation[];
  novedades: Novedad[];
  signatureTemplates: SignatureTemplate[];
  documentTemplates: DocumentTemplate[];
  preselectedEmployeeForDoc: string | null;
  setPreselectedEmployeeForDoc: (id: string | null) => void;
  // Auth Actions
  login: (email: string, pass: string) => Promise<void>;
  logout: () => void;
  initializeAuthListener: () => void; // Para persistencia de sesión

  // Data Actions
  fetchInitialData: (force?: boolean) => Promise<void>;
  toggleEmployeeStatus: (id: string) => Promise<void>;
  updateEmployee: (id: string, data: Partial<Employee>) => Promise<void>;
  deleteEmployee: (id: string) => Promise<void>;

  // Special Action: Create User + Employee Doc
  addEmployee: (employeeData: Omit<Employee, 'id'>, password: string) => Promise<void>;

  addAttendanceLog: (log: Omit<AttendanceLog, 'id' | 'timestamp'>) => Promise<void>;
  getEmployeeByUserId: (uid: string) => Employee | undefined;
  uploadDocument: (doc: Omit<Document, 'id' | 'uploadDate'>) => Promise<void>;

  bulkAddEmployees: (employees: any[]) => Promise<void>; // Actualizado tipo
  saveF30Comparison: (record: Omit<ComparisonRecord, 'id' | 'timestamp'>) => void;
  saveContractRecord: (record: Omit<ContractRecord, 'id' | 'timestamp'>) => Promise<void>;
  fetchContractHistory: () => Promise<void>;
  fetchContratos: (filtros?: { colaboradorId?: string; estado?: string; limit?: number }) => Promise<void>;
  createContrato: (contrato: Omit<Contrato, 'id'>) => Promise<string>;
  updateContrato: (id: string, data: Partial<Contrato>) => Promise<void>;
  renewContrato: (contratoAnteriorId: string, nuevoContrato: Omit<Contrato, 'id' | 'contratoAnteriorId' | 'numeroRenovacion'>) => Promise<string>;
  linkDocumentToContract: (contratoId: string, documentoId: string, estadoDocumental?: import('../types/phase1').EstadoDocumental, observaciones?: string) => Promise<void>;

  // Site Actions
  addSite: (site: Omit<Site, 'id'>) => Promise<void>;
  updateSite: (id: number, site: Partial<Site>) => Promise<void>;
  deleteSite: (id: number) => Promise<void>;
  bulkAddSites: (sites: Omit<Site, 'id'>[]) => Promise<void>;
  toggleSiteStatus: (id: number) => Promise<void>;

  // Daily Payments Actions
  fetchDailyPayments: () => Promise<void>;
  addDailyPayment: (payment: Omit<DailyPayment, 'id' | 'createdAt' | 'status'>) => Promise<void>;
  updateDailyPayment: (id: string, data: Partial<DailyPayment>) => Promise<void>;
  markPaymentAsPaid: (id: string, paidBy: string) => Promise<void>;
  deleteDailyPayment: (id: string) => Promise<void>;
  bulkMarkAsPaid: (ids: string[], paidBy: string) => Promise<void>;

  bulkMarkAdvancesAsPaid: (ids: string[]) => Promise<void>;

  fetchAdvances: () => Promise<void>;
  addAdvances: (advancesArr: Omit<Advance, 'id' | 'createdAt' | 'status'>[]) => Promise<void>;
  deleteAdvance: (id: string) => Promise<void>;
  markAdvanceAsPaid: (id: string) => Promise<void>;

  // UI Actions
  showNotification: (message: string, type: AppNotification['type']) => void;
  hideNotification: (id: string) => void;
  showConfirmation: (config: AppConfirmation) => void;
  hideConfirmation: () => void;
  uploadFile: (file: File | Blob, path: string) => Promise<string>;

  // Notification Push Actions
  registerFCMToken: (employeeId: string, token: string) => Promise<void>;

  // Supervisor Management Actions
  fetchSupervisorTasks: () => Promise<void>;
  addSupervisorTask: (task: Omit<SupervisorTask, 'id' | 'createdAt' | 'status'>) => Promise<void>;
  updateSupervisorTask: (id: string, data: Partial<SupervisorTask>) => Promise<void>;
  deleteSupervisorTask: (id: string) => Promise<void>;

  // Checklist Template Actions
  fetchChecklistTemplates: () => Promise<void>;
  addChecklistTemplate: (template: Omit<ChecklistTemplate, 'id' | 'createdAt'>) => Promise<void>;
  deleteChecklistTemplate: (id: string) => Promise<void>;

  // Resignation Actions
  fetchResignationRequests: () => Promise<void>;
  addResignationRequest: (request: Omit<ResignationRequest, 'id' | 'createdAt' | 'status'>) => Promise<void>;
  updateResignationRequestStatus: (id: string, status: ResignationRequest['status']) => Promise<void>;
  deleteResignationRequest: (id: string) => Promise<void>;

  fetchRecurringTasks: () => Promise<void>;
  fetchSubTasks: () => Promise<void>;

  // Recurring Tasks Actions
  addRecurringTask: (task: Omit<RecurringSupervisorTask, 'id' | 'createdAt' | 'lastGeneratedAt'>) => Promise<void>;
  deleteRecurringTask: (id: string) => Promise<void>;
  toggleRecurringTask: (id: string, active: boolean) => Promise<void>;

  // SubTasks Actions
  addSupervisorSubTask: (task: Omit<SupervisorSubTask, 'id' | 'createdAt'>) => Promise<void>;
  updateSupervisorSubTask: (id: string, status: SupervisorSubTask['status']) => Promise<void>;
  deleteSupervisorSubTask: (id: string) => Promise<void>;

  // Board Note Actions
  fetchBoardNotes: () => Promise<void>;
  addBoardNote: (note: Omit<BoardNote, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateBoardNote: (id: string, data: Partial<BoardNote>) => Promise<void>;
  deleteBoardNote: (id: string) => Promise<void>;

  fetchAttendanceLogs: () => Promise<void>;
  uploadAttendancePhoto: (file: Blob, filename: string) => Promise<string>;
  forceCloseAttendance: (logId: string, endTimestamp: string, note?: string, closureType?: 'cierre forzado' | 'cierre por Admin') => Promise<void>;
  checkAndCloseStaleShifts: () => Promise<void>;

  // Round Actions
  guardRounds: GuardRound[];
  fetchGuardRounds: () => Promise<void>;
  addGuardRound: (round: Omit<GuardRound, 'id' | 'startTime' | 'status'>) => Promise<string>;
  updateGuardRound: (id: string, data: Partial<GuardRound>) => Promise<void>;
  isSyncing: boolean;
  processSyncQueue: () => Promise<void>;

  // Loan Actions
  fetchLoans: () => Promise<void>;
  addLoan: (loan: Omit<Loan, 'id' | 'createdAt' | 'status'>) => Promise<void>;
  updateLoan: (id: string, data: Partial<Loan>) => Promise<void>;
  deleteLoan: (id: string) => Promise<void>;
  uploadLoanPdf: (file: File, filename: string) => Promise<string>;
  uploadBase64: (data: string | Blob, path: string) => Promise<string>;
  // Digital Document Actions
  fetchDigitalDocuments: () => Promise<void>;
  addDigitalDocument: (doc: Omit<DigitalDocument, 'id' | 'createdAt' | 'status'>) => Promise<string>;
  signDigitalDocument: (id: string, signedUrl: string, metadata: DigitalDocument['metadata'], signedStoragePath?: string) => Promise<void>;
  markDigitalDocumentsDownloaded: (ids: string[]) => Promise<void>;
  deleteDigitalDocument: (id: string) => Promise<void>;
  unsubDigitalDocuments: () => void;
  // Vacation Actions
  fetchVacations: () => Promise<void>;
  addVacation: (vacation: Omit<Vacation, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateVacationStatus: (id: string, newStatus: Vacation['status'], actorUid: string) => Promise<void>;
  // Novedades Actions
  fetchNovedades: (siteIds?: string[]) => Promise<void>;
  addNovedad: (novedad: Omit<Novedad, 'id' | 'createdAt'>) => Promise<string>;
  // Registro enriquecido de Incidencias y Novedades (GG.SS.)
  addRegistroNovedad: (data: Omit<RegistroNovedad, 'id' | 'creadoEn' | 'fechaHoraServidor'>) => Promise<string>;
  // Signature Template Actions
  fetchSignatureTemplates: () => Promise<void>;
  addSignatureTemplate: (tpl: Omit<SignatureTemplate, 'id' | 'creadoEn'>) => Promise<string>;
  updateSignatureTemplate: (id: string, data: Partial<SignatureTemplate>) => Promise<void>;
  deleteSignatureTemplate: (id: string) => Promise<void>;
  // Document Template Actions (NUEVO — Plantillas Documentales)
  fetchDocumentTemplates: () => Promise<void>;
  addDocumentTemplate: (tpl: Omit<DocumentTemplate, 'id' | 'creadoEn'>) => Promise<string>;
  updateDocumentTemplate: (id: string, data: Partial<DocumentTemplate>) => Promise<void>;
  deleteDocumentTemplate: (id: string) => Promise<void>;
}

/**
 * Elimina recursivamente o filtra propiedades con valor `undefined` para evitar que Firestore SDK
 * arroje errores fatales de "Unsupported field value: undefined".
 */
export function cleanFirestorePayload<T extends Record<string, any>>(obj: T): Partial<T> {
  const result: any = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      result[key] = val;
    }
  }
  return result;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      currentUser: null,
      employees: [],
      sites: [],
      attendanceLogs: [],
      documents: [],

      f30History: [],
      contractHistory: [],
      contratos: [],
      dailyPayments: [],
      advances: [],
      supervisorTasks: [],
      checklistTemplates: [],
      resignationRequests: [],
      recurringSupervisorTasks: [],
      supervisorSubTasks: [],
      boardNotes: [],
      guardRounds: [],
      loans: [],
      digitalDocuments: [],
      vacations: [],
      novedades: [],
      signatureTemplates: [],
      documentTemplates: [],
      notifications: [],
      preselectedEmployeeForDoc: null,
      setPreselectedEmployeeForDoc: (id) => set({ preselectedEmployeeForDoc: id }),

      confirmation: null,
      isLoading: false,
      lastFetchTimestamp: null,
      authInitialized: false,
      isSyncing: false,
      unsubDigitalDocuments: () => { },

      processSyncQueue: async () => {
        const { isSyncing, currentUser } = get();
        if (isSyncing) return;

        // CRITICAL: Only process operations for the currently authenticated user
        const userId = currentUser?.uid;
        if (!userId) {
          console.log('[SyncQueue] No hay usuario autenticado. Saltando sincronización.');
          return;
        }

        const status = await Network.getStatus();
        if (!status.connected) return;

        set({ isSyncing: true });

        try {
          await SyncQueueService.recoverStaleSyncingItems(userId);
          await SyncQueueService.compactPendingUpdateRounds();
          const failedIdsInRun = new Set<string>();
          let pending = await SyncQueueService.getPending(userId);

          while (pending.length > 0) {
            console.log(`[SyncQueue] Procesando ${pending.length} elementos pendientes para usuario ${userId}...`);

            for (const item of pending) {
            // Double-check: never process another user's operation
            if (item.userId && item.userId !== userId) {
              console.warn(`[SyncQueue] Item ${item.id} pertenece a ${item.userId}, no al usuario actual ${userId}. Saltando.`);
              continue;
            }

            try {
              await SyncQueueService.markSyncing(item);

              if (item.actionType === 'ADD_ROUND') {
                await setDoc(doc(db, "Rondas", item.payload.id), item.payload);
                await SyncQueueService.markCompleted(item.id);
                console.log(`[SyncQueue] ADD_ROUND ${item.payload.id} sincronizado.`);

              } else if (item.actionType === 'UPDATE_ROUND') {
                await updateDoc(doc(db, "Rondas", item.payload.id), item.payload.data);
                await SyncQueueService.markCompleted(item.id);
                if (item.payload?.data?.status === 'COMPLETED') {
                  try {
                    const { roundsDB } = await import('../lib/roundsDB');
                    await roundsDB.clearPointsForRound(item.payload.id);
                  } catch { /* non-blocking verified post-sync cleanup */ }
                }
                console.log(`[SyncQueue] UPDATE_ROUND ${item.payload.id} sincronizado.`);

              } else if (item.actionType === 'UPLOAD_EVIDENCE') {
                const { roundId, photoBase64, photoBlob, lat, lng, timestamp } = item.payload;
                let blob: Blob | null = photoBlob instanceof Blob && photoBlob.size > 0 ? photoBlob : null;

                if (!blob) {
                  if (!photoBase64 || typeof photoBase64 !== 'string' || photoBase64.length < 100) {
                    console.error(`[SyncQueue] UPLOAD_EVIDENCE ${item.id}: payload corrupto o vacío. Descartando.`, { len: photoBase64?.length });
                    await SyncQueueService.markCompleted(item.id);
                    continue;
                  }
                  const res = await fetch(photoBase64);
                  blob = await res.blob();
                }

                const mimeType = blob.type || (typeof photoBase64 === 'string' && photoBase64.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg');
                const isWebP = mimeType.includes('webp');
                const ext = isWebP ? 'webp' : 'jpg';
                const ownerUid = item.userId || userId;
                const fileName = `foto_${item.operationId}_${Date.now()}.${ext}`;
                const folder = `evidencias/${ownerUid}/${roundId}`;
                const contentType = isWebP ? 'image/webp' : 'image/jpeg';

                console.log(`[SyncQueue] Subiendo foto a Bunny.net para ronda ${roundId}, bytes: ${blob.size}`);

                const generateBunnyUploadUrl = httpsCallable<{fileName: string, folder: string, contentType: string}, {uploadUrl: string, finalUrl: string}>(functions, 'generateBunnyUploadUrl');
                const bunnyRes = await generateBunnyUploadUrl({ fileName, folder, contentType });
                const { uploadUrl, finalUrl } = bunnyRes.data;

                const uploadRes = await fetch(uploadUrl, {
                  method: 'PUT',
                  body: blob,
                  headers: { 'Content-Type': contentType }
                });

                if (!uploadRes.ok) {
                  throw new Error(`Error subiendo a Bunny.net: ${uploadRes.statusText}`);
                }

                await updateDoc(doc(db, "Rondas", roundId), {
                  evidences: arrayUnion({ photoUrl: finalUrl, lat, lng, timestamp })
                });
                await SyncQueueService.markCompleted(item.id);
                console.log(`[SyncQueue] UPLOAD_EVIDENCE ${item.id} sincronizado en Bunny. URL: ${finalUrl}`);

              } else if (item.actionType === 'ADD_NOVEDAD') {
                const { registroId, data } = item.payload;
                await setDoc(doc(db, 'novedades', registroId), data);
                await SyncQueueService.markCompleted(item.id);
                set(state => ({
                  novedades: state.novedades.map((n: any) =>
                    n.id === registroId ? { ...n, _pendingSync: false } : n
                  )
                }));
                console.log(`[SyncQueue] ADD_NOVEDAD ${registroId} sincronizado.`);

              } else if (item.actionType === 'UPLOAD_NOVEDAD_PHOTO') {
                const { registroId, photoBase64, photoBlob, photoIndex, uploadedUrl } = item.payload;
                let downloadUrl: string | undefined =
                  typeof uploadedUrl === 'string' && uploadedUrl.startsWith('https://')
                    ? uploadedUrl
                    : undefined;

                if (!downloadUrl) {
                  const mediaPayload: Blob | string | null =
                    photoBlob instanceof Blob && photoBlob.size > 0
                      ? photoBlob
                      : (typeof photoBase64 === 'string' && photoBase64.length >= 100 ? photoBase64 : null);

                  if (!mediaPayload) {
                    console.error(`[SyncQueue] UPLOAD_NOVEDAD_PHOTO ${item.id}: payload de imagen corrupto o vacío. Descartando.`);
                    await SyncQueueService.markCompleted(item.id);
                    continue;
                  }

                  const isWebP = mediaPayload instanceof Blob
                    ? mediaPayload.type.includes('webp')
                    : mediaPayload.startsWith('data:image/webp');
                  const ext = isWebP ? 'webp' : 'jpg';
                  const ownerUid = item.userId || userId;
                  const fileName = `novedades/${ownerUid}/${registroId}/foto_${photoIndex}_${item.operationId}.${ext}`;
                  downloadUrl = await get().uploadBase64(mediaPayload, fileName);

                  // Evitar re-subir el binario a Storage si falla solo el updateDoc posterior
                  item.payload = { ...item.payload, uploadedUrl: downloadUrl };
                  await SyncQueueService.markSyncing(item);
                }

                await updateDoc(doc(db, 'novedades', registroId), {
                  evidencias: arrayUnion(downloadUrl)
                });
                await SyncQueueService.markCompleted(item.id);
                set(state => ({
                  novedades: (state.novedades || []).map((n: any) => {
                    if (n.id !== registroId) return n;
                    const existing: string[] = Array.isArray(n.evidencias) ? n.evidencias : [];
                    return existing.includes(downloadUrl!)
                      ? n
                      : { ...n, evidencias: [...existing, downloadUrl!] };
                  })
                }));
                console.log(`[SyncQueue] UPLOAD_NOVEDAD_PHOTO ${item.id} sincronizado. URL: ${downloadUrl}`);

              } else if (item.actionType === 'ADD_VISITA_SUPERVISOR') {
                // Módulo Visitas de Supervisor: doc idempotente (ID = visitId)
                const { sincronizarDocumentoVisita } = await import('../lib/visitasSupervisor/visitasService');
                await sincronizarDocumentoVisita(item);
                await SyncQueueService.markCompleted(item.id);
                console.log(`[SyncQueue] ADD_VISITA_SUPERVISOR ${item.payload?.visitId} sincronizado.`);

              } else if (item.actionType === 'UPLOAD_VISITA_PHOTO') {
                const { sincronizarFotoVisita } = await import('../lib/visitasSupervisor/visitasService');
                await sincronizarFotoVisita(item, get().uploadBase64, userId);
                await SyncQueueService.markCompleted(item.id);
                console.log(`[SyncQueue] UPLOAD_VISITA_PHOTO ${item.payload?.fotoId} sincronizado.`);
              }

            } catch (err: any) {
              console.error(`[SyncQueue] Error procesando item ${item.id} (${item.actionType}):`, err);
              failedIdsInRun.add(item.id);
              await SyncQueueService.incrementRetry(item, err?.message || String(err));
              // Each operation fails independently — continue with the next item.
            }
          } // End of for loop
          
          // Re-evaluate pending for this user (excluding items that already failed in this pass)
          pending = (await SyncQueueService.getPending(userId)).filter(p => !failedIdsInRun.has(p.id));
        } // End of while loop
        
        } finally {
          set({ isSyncing: false });
        }
      },


      initializeAuthListener: () => {
        onAuthStateChanged(auth, async (firebaseUser) => {
          if (firebaseUser) {
            // Si el usuario ya fue autenticado e inicializado por login() recientemente (<30s),
            // evitar re-ejecutar el ciclo completo y mantener authInitialized en true
            const current = get().currentUser;
            const lastFetch = get().lastFetchTimestamp;
            if (current && current.uid === firebaseUser.uid && lastFetch && (Date.now() - lastFetch < 30000)) {
              set({ authInitialized: true });
              return;
            }

            // Inicio de sesión o recarga de página:
            // Aseguramos que authInitialized esté en false mientras cargamos datos críticos
            set({ authInitialized: false, isLoading: true });
            try {
              const docRef = doc(db, "Colaboradores", firebaseUser.uid);
              const docSnap = await getDoc(docRef);
              let userRole: Role = 'worker';
              let empData: Employee | null = null;

              if (docSnap.exists()) {
                empData = { ...docSnap.data(), id: firebaseUser.uid } as Employee;
                
                // IMPORTANTE: Limpiar forceLogout ANTES de setear currentUser
                // para evitar que el listener de WorkerAttendance dispare logout() inmediatamente
                if (empData.forceLogout === true) {
                  try {
                    await updateDoc(docRef, { forceLogout: false });
                    console.log("[AUTH] forceLogout limpiado antes de setear usuario");
                  } catch (e) {
                    console.error("[AUTH] Error limpiando forceLogout:", e);
                  }
                }
                userRole = (empData.role as Role) || 'worker';
              }

              const currentUserObj = {
                uid: firebaseUser.uid,
                email: firebaseUser.email,
                role: userRole
              };

              set({
                currentUser: currentUserObj,
                employees: empData ? [empData] : get().employees
              });

              // Cargar datos iniciales para cualquier rol
              await get().fetchInitialData(true);
            } catch (e) {
              console.error("Error fetching user profile", e);
            } finally {
              set({ authInitialized: true, isLoading: false });
            }
          } else {
            set({ currentUser: null, employees: [], authInitialized: true, isLoading: false });
          }
        });
      },

      login: async (identifier, pass) => {
        set({ isLoading: true });
        try {
          let uid = "";
          let userEmail: string | null = null;
          
          if (identifier.includes('@')) {
            // Login normal con correo
            const userCredential = await signInWithEmailAndPassword(auth, identifier, pass);
            uid = userCredential.user.uid;
            userEmail = userCredential.user.email;
          } else {
            // Login con RUT
            const loginWithRutFn = httpsCallable(functions, 'loginWithRut');
            const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
            
            const result = await loginWithRutFn({ 
              rut: identifier, 
              password: pass,
              apiKey
            });
            
            const data = result.data as { token: string };
            const userCredential = await signInWithCustomToken(auth, data.token);
            uid = userCredential.user.uid;
            userEmail = userCredential.user.email;
          }
          
          // Cargar ficha y rol inmediatamente
          let userRole: Role = 'worker';
          let empData: Employee | null = null;
          try {
            const docRef = doc(db, "Colaboradores", uid);
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
              empData = { ...docSnap.data(), id: uid } as Employee;
              if (empData.forceLogout) {
                await updateDoc(docRef, { forceLogout: false }).catch(console.error);
              }
              userRole = (empData.role as Role) || 'worker';
            }
          } catch (e) {
            console.error("Error clearing forceLogout flag / loading profile in login:", e);
          }

          const resolvedEmail = userEmail || (empData?.email || (identifier.includes('@') ? identifier : `${identifier}@ggss.cl`));
          const currentUserObj = {
            uid,
            email: resolvedEmail,
            role: userRole
          };

          // Pre-sembrar currentUser y employees para que el perfil esté disponible de inmediato
          set({
            currentUser: currentUserObj,
            employees: empData ? [empData] : get().employees
          });

          // Cargar datos iniciales de inmediato antes de soltar el spinner del login
          await get().fetchInitialData(true);
          
        } catch (error: any) {
          console.error("Login error:", error);
          throw error;
        } finally {
          set({ isLoading: false, authInitialized: true });
        }
      },

      logout: async () => {
        try {
          // Desvincular el token FCM de este dispositivo ANTES de cerrar sesión
          try {
            const fcmToken = localStorage.getItem('ggss_fcm_token');
            if (fcmToken && auth.currentUser) {
              await httpsCallable(functions, 'registerFcmToken')({ token: fcmToken, remove: true });
              localStorage.removeItem('ggss_fcm_token');
            }
          } catch (e) {
            console.warn('No se pudo desvincular el token FCM al cerrar sesión:', e);
          }

          // Detener sincronización antes de cerrar sesión
          // Las operaciones pendientes del usuario se PRESERVAN en la cola
          const { SyncManager } = await import('../lib/SyncManager');
          SyncManager.destroy();
          
          await signOut(auth);
          get().unsubDigitalDocuments();
          get().hideConfirmation();
          set({ currentUser: null, employees: [] });
        } catch (error) {
          console.error("Logout error:", error);
        }
      },

      fetchInitialData: async (force = false) => {
        const { currentUser, lastFetchTimestamp } = get();
        if (!currentUser) return;

        // Debounce: No hacer fetch si el último fue hace menos de 60 segundos
        // A menos que sea un "force" reload (ej: clic manual en botón Recargar)
        const now = Date.now();
        if (!force && lastFetchTimestamp && (now - lastFetchTimestamp < 60000)) {
          console.log("Fetch skipped: datos cacheados recientemente (<60s)");
          return;
        }

        set({ isLoading: true });
        try {
          // 1. Cargar Colaboradores (Admin: Todos, Worker: Solo él mismo)
          const empCol = collection(db, "Colaboradores");
          let loadedEmployees: Employee[] = [];

          if (currentUser.role === 'admin' || currentUser.role === 'supervisor' || currentUser.role === 'rrhh' || currentUser.role === 'jefe_operaciones') {
            const empSnapshot = await getDocs(empCol);
            empSnapshot.forEach((doc) => {
              loadedEmployees.push({ ...doc.data(), id: doc.id } as Employee);
            });
          } else {
            // Un Worker solo ve su propia ficha por eficiencia
            // Intentamos obtener el documento directo por UID
            const docRef = doc(db, "Colaboradores", currentUser.uid);
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
              loadedEmployees.push({ ...docSnap.data(), id: docSnap.id } as Employee);
            } else {
              // Fallback: intentar por campo 'id' si el UID no es el nombre del doc
              const q = query(empCol, where("id", "==", currentUser.uid));
              const qSnapshot = await getDocs(q);
              qSnapshot.forEach((doc) => {
                loadedEmployees.push({ ...doc.data(), id: doc.id } as Employee);
              });
            }
          }

          // 2. Cargar Sucursales (Necesario para todos para saber donde marcan)
          const siteSnapshot = await getDocs(collection(db, "Sucursales"));
          const loadedSites: Site[] = [];
          siteSnapshot.forEach((doc) => {
            const data = doc.data() as Site;
            if (!data.cargosFijos || data.cargosFijos.length === 0) {
              data.cargosFijos = ['Chaleco Anticorte'];
            }
            loadedSites.push(data);
          });

          // 3. Cargar Tareas de Supervisores (Solo Admin/Supervisor)
          let loadedTasks: SupervisorTask[] = [];
          if (currentUser.role === 'admin') {
            const taskSnapshot = await getDocs(collection(db, "SupervisorTasks"));
            taskSnapshot.forEach((doc) => {
              loadedTasks.push({ ...doc.data(), id: doc.id } as SupervisorTask);
            });
          } else if (currentUser.role === 'supervisor') {
            const q = query(collection(db, "SupervisorTasks"), where("supervisorId", "==", currentUser.uid));
            const taskSnapshot = await getDocs(q);
            taskSnapshot.forEach((doc) => {
              loadedTasks.push({ ...doc.data(), id: doc.id } as SupervisorTask);
            });
          }

          // 4. Cargar Plantillas (Solo Admin/Supervisor)
          let loadedTemplates: ChecklistTemplate[] = [];
          if (currentUser.role === 'admin' || currentUser.role === 'supervisor') {
            const templateSnapshot = await getDocs(collection(db, "ChecklistTemplates"));
            templateSnapshot.forEach((doc) => {
              loadedTemplates.push({ ...doc.data(), id: doc.id } as ChecklistTemplate);
            });
          }

          set({
            employees: loadedEmployees,
            sites: loadedSites,
            supervisorTasks: loadedTasks,
            checklistTemplates: loadedTemplates
          });

          // Llamadas "Smart" a otras colecciones - Esperar a que terminen para que los datos estén listos
          await Promise.all([
            get().fetchAttendanceLogs(),
            get().fetchGuardRounds(),
            get().fetchLoans(),
            get().fetchDigitalDocuments(),
            ...(currentUser.role === 'admin' || currentUser.role === 'supervisor' || currentUser.role === 'rrhh' || currentUser.role === 'jefe_operaciones' ? [
              get().fetchResignationRequests(),
              get().fetchRecurringTasks(),
              get().fetchSubTasks(),
              get().fetchBoardNotes(),
              get().fetchDailyPayments(),
              get().fetchAdvances(),
              get().fetchContractHistory()
            ] : []),
            ...(currentUser.role === 'admin' || currentUser.role === 'rrhh' ? [
              get().fetchVacations()
            ] : [])
          ]);
          
          set({ lastFetchTimestamp: Date.now() });

        } catch (error) {
          console.error("Error cargando datos:", error);
        } finally {
          set({ isLoading: false });
        }
      },

      addEmployee: async (employeeData, password) => {
        set({ isLoading: true });
        try {
          const rutNorm = normalizeRut(employeeData.rut);
          if (!rutNorm) throw new Error("RUT es requerido");
          
          // Pre-check para no crear Auth user innecesariamente
          const indexRef = doc(db, "RutIndex", rutNorm);
          const indexSnap = await getDoc(indexRef);
          if (indexSnap.exists()) {
            throw new Error("RUT_ALREADY_EXISTS");
          }

          // 1. Crear usuario en Firebase Auth usando la instancia secundaria
          const userCredential = await createUserWithEmailAndPassword(secondaryAuth, employeeData.email, password);
          const newUid = userCredential.user.uid;

          const newEmployee: Employee = {
            ...employeeData,
            id: newUid,
            rutNormalized: rutNorm,
            tempPasswordLog: password
          };

          try {
            await runTransaction(db, async (transaction) => {
              const txIndexDoc = await transaction.get(indexRef);
              if (txIndexDoc.exists()) {
                throw new Error("RUT_ALREADY_EXISTS");
              }
              const colRef = doc(db, "Colaboradores", newUid);
              transaction.set(colRef, newEmployee);
              transaction.set(indexRef, {
                uid: newUid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
              });
            });
          } catch (error: any) {
             // Rollback Auth user si falla la transacción
             if (secondaryAuth.currentUser) {
               await secondaryAuth.currentUser.delete().catch(e => console.error("Failed to cleanup auth", e));
             }
             throw error;
          }

          set(state => ({ employees: [...state.employees, newEmployee] }));
          await signOut(secondaryAuth);
          console.log("Empleado creado exitosamente con UID:", newUid);

        } catch (error: any) {
          console.error("Error creando empleado:", error);
          if (error.message === 'RUT_ALREADY_EXISTS') {
            get().showNotification("El RUT ya está registrado en el sistema.", "warning");
          } else if (error.code === 'auth/email-already-in-use') {
            get().showNotification("El correo electrónico ya está registrado.", "warning");
          } else {
            get().showNotification("Error al crear el usuario: " + error.message, "error");
          }
          throw error;
        } finally {
          set({ isLoading: false });
        }
      },

      toggleEmployeeStatus: async (id) => {
        const emp = get().employees.find(e => e.id === id);
        if (!emp) return;
        const newStatus = !emp.isActive;

        set((state) => ({
          employees: state.employees.map(e => e.id === id ? { ...e, isActive: newStatus } : e)
        }));

        try {
          const docRef = doc(db, 'Colaboradores', id);
          await updateDoc(docRef, { isActive: newStatus });
        } catch (error) {
          console.error("Error updating status:", error);
        }
      },

      updateEmployee: async (id, data) => {
        try {
          const emp = get().employees.find(e => e.id === id);
          if (!emp) throw new Error("Empleado no encontrado");

          // 1. Nunca permitir dejar el RUT vacío o inválido al editar
          if (data.rut !== undefined) {
            const candidateNorm = normalizeRut(data.rut);
            if (!candidateNorm || candidateNorm.length < 7) {
              throw new Error("RUT_REQUIRED");
            }
          }

          const oldRutNorm = emp.rutNormalized || normalizeRut(emp.rut);
          let newRutNorm: string | undefined = undefined;
          if (data.rut !== undefined) {
            const candidateNorm = normalizeRut(data.rut);
            if (candidateNorm !== oldRutNorm) {
              newRutNorm = candidateNorm;
              (data as any).rutNormalized = newRutNorm;
            } else if (!emp.rutNormalized && candidateNorm) {
              (data as any).rutNormalized = candidateNorm;
            }
          }

          if (newRutNorm) {
            await runTransaction(db, async (transaction) => {
               const newIndexRef = doc(db, "RutIndex", newRutNorm!);
               const checkSnap = await transaction.get(newIndexRef);
               if (checkSnap.exists()) {
                 const ownerUid = checkSnap.data()?.uid;
                 if (ownerUid && ownerUid !== id) {
                   // Verificar si el dueño del RutIndex aún existe en Colaboradores; si fue eliminado, reclamar el índice huérfano
                   const ownerEmpSnap = await transaction.get(doc(db, 'Colaboradores', ownerUid));
                   if (ownerEmpSnap.exists()) {
                     throw new Error("RUT_ALREADY_EXISTS");
                   }
                 }
               }

               let shouldDeleteOldIndex = false;
               let oldIndexRef: ReturnType<typeof doc> | null = null;
               if (oldRutNorm && oldRutNorm !== newRutNorm) {
                 oldIndexRef = doc(db, "RutIndex", oldRutNorm);
                 const oldSnap = await transaction.get(oldIndexRef);
                 if (oldSnap.exists() && oldSnap.data()?.uid === id) {
                   shouldDeleteOldIndex = true;
                 }
               }

               const docRef = doc(db, 'Colaboradores', id);

               if (shouldDeleteOldIndex && oldIndexRef) {
                 transaction.delete(oldIndexRef);
               }
               transaction.set(newIndexRef, {
                 uid: id,
                 createdAt: serverTimestamp(),
                 updatedAt: serverTimestamp()
               });
               // @ts-ignore
               transaction.update(docRef, data);
            });
          } else {
             const docRef = doc(db, 'Colaboradores', id);
             // @ts-ignore
             await updateDoc(docRef, data);
          }

          // ── Sincronizar email en Firebase Authentication ──────────────────────
          // El email es la credencial de login; si cambia en Firestore pero no en
          // Auth, el trabajador queda bloqueado. Lo sincronizamos via Cloud Function
          // que usa Admin SDK (único método sin re-autenticación del usuario).
          if (data.email && data.email !== emp.email) {
            try {
              const updateEmailFn = httpsCallable<{ uid: string; newEmail: string }, { success: boolean; authSynced?: boolean; reason?: string }>(functions, 'updateEmployeeEmail');
              const res = await updateEmailFn({ uid: id, newEmail: data.email });
              if (res.data?.authSynced === false && res.data?.reason === 'no-auth-account') {
                // Colaborador legacy/importado sin cuenta activa en Auth: el correo queda guardado en Firestore.
                console.log(`[updateEmployee] UID ${id} sin cuenta en Auth. Email guardado en Firestore.`);
                get().showNotification('Correo actualizado en la ficha. Si requiere acceso a la app, genere su contraseña.', 'info');
              } else {
                console.log(`[updateEmployee] Email de Auth sincronizado para UID ${id}`);
              }
            } catch (emailError: any) {
              console.error('[updateEmployee] Error sincronizando email en Auth:', emailError);
              // Revertir el email en Firestore para mantener consistencia
              const docRef = doc(db, 'Colaboradores', id);
              await updateDoc(docRef, { email: emp.email ?? '' }).catch(() => {});
              const code: string = emailError?.code || '';
              if (code.includes('already-exists')) {
                throw new Error('No se pudo actualizar el correo: ya está registrado para otro usuario. El cambio fue revertido.');
              }
              if (code.includes('invalid-argument')) {
                throw new Error('No se pudo actualizar el correo: el formato no es válido. El cambio fue revertido.');
              }
              throw new Error('No se pudo actualizar el correo en el sistema de autenticación. El cambio fue revertido.');
            }
          }

          set((state) => ({
            employees: state.employees.map(e => e.id === id ? { ...e, ...data } : e)
          }));
        } catch (error: any) {
          console.error("Error updating employee:", error);
          if (error.message === 'RUT_REQUIRED') {
            get().showNotification("El RUT es obligatorio y no puede quedar vacío.", "error");
          } else if (error.message === 'RUT_ALREADY_EXISTS') {
            get().showNotification("El RUT ya está registrado en el sistema.", "warning");
          } else if (error.message?.includes('No se pudo actualizar el correo')) {
            get().showNotification(error.message, "error");
          }
          throw error;
        }
      },

      deleteEmployee: async (id) => {
        const empToDelete = get().employees.find(e => e.id === id);
        set((state) => ({ employees: state.employees.filter(e => e.id !== id) }));
        try {
          let rutNorm = empToDelete ? (empToDelete.rutNormalized || normalizeRut(empToDelete.rut)) : '';
          if (!rutNorm) {
            const snap = await getDoc(doc(db, 'Colaboradores', id));
            if (snap.exists()) {
              const d = snap.data() as any;
              rutNorm = d.rutNormalized || normalizeRut(d.rut);
            }
          }

          await deleteDoc(doc(db, 'Colaboradores', id));

          // Limpiar RutIndex si pertenece al colaborador eliminado para evitar índices huérfanos
          if (rutNorm) {
            const indexRef = doc(db, 'RutIndex', rutNorm);
            const indexSnap = await getDoc(indexRef);
            if (indexSnap.exists() && indexSnap.data()?.uid === id) {
              await deleteDoc(indexRef);
            }
          }
          // Nota: El usuario de Auth sigue existiendo. Firebase Client SDK no permite borrar usuarios
          // fácilmente sin re-autenticación. En un entorno real, se usaría Cloud Functions.
        } catch (error) {
          console.error("Error deleting from DB:", error);
        }
      },

      addAttendanceLog: async (log) => {
        const id = "att_" + Date.now();
        const timestamp = (log as any).timestamp || new Date().toISOString();
        const newLogEntry: AttendanceLog = {
          ...log,
          id,
          timestamp,
        };

        // Sanitizar el objeto para eliminar campos con valor 'undefined'
        Object.keys(newLogEntry).forEach(key => {
          if (newLogEntry[key as keyof AttendanceLog] === undefined) {
            delete newLogEntry[key as keyof AttendanceLog];
          }
        });

        try {
          await setDoc(doc(db, 'Asistencia', id), newLogEntry);
          
          // SINCRONIZACIÓN CON GESTIÓN DE TURNOS
          
          // DETERMINAR FECHA DE LA JORNADA:
          // 1. Usar localDate explícita si viene (fecha local del cliente)
          // 2. Usar fecha del shiftId si existe (prog_site_emp_YYYY-MM-DD)
          // 3. Calcular fecha local como fallback (NO usar timestamp.split('T')[0] que es UTC)
          let jornadaDate = (log as any).localDate || '';
          
          // Si no hay localDate, calcular desde componentes locales de Date
          if (!jornadaDate) {
            const localNow = new Date();
            jornadaDate = `${localNow.getFullYear()}-${String(localNow.getMonth() + 1).padStart(2, '0')}-${String(localNow.getDate()).padStart(2, '0')}`;
          }
          
          if (log.shiftId && typeof log.shiftId === 'string' && log.shiftId.includes('_')) {
            const parts = log.shiftId.split('_');
            const datePart = parts[parts.length - 1]; 
            if (datePart.match(/^\d{4}-\d{2}-\d{2}$/)) {
              jornadaDate = datePart;
            }
          }

          const siteId = log.siteId || 'sin_sucursal';
          const digId = `${siteId}_${log.employeeId}_${jornadaDate}`;

          console.log("[SYNC TURNOS] Tipo:", log.type, "| digId:", digId, "| jornadaDate:", jornadaDate, "| siteId:", siteId, "| shiftId:", log.shiftId);

          if (log.type === 'check_in') {
            try {
              await setDoc(doc(db, 'asistencia_digital', digId), {
                employeeId: log.employeeId,
                siteId: siteId,
                timestamp: Timestamp.fromDate(new Date()),
                isValidated: true,
                type: 'check_in',
                date: jornadaDate
              });
              console.log("[SYNC TURNOS] ✅ asistencia_digital creado con éxito:", digId);
              
              // Actualizar ficha del colaborador para que pueda hacer rondas
              if (log.employeeId && siteId !== 'sin_sucursal') {
                await updateDoc(doc(db, 'Colaboradores', log.employeeId), {
                  currentSiteId: isNaN(Number(siteId)) ? siteId : Number(siteId)
                });
              }
            } catch (syncError) {
              console.error("[SYNC TURNOS] ❌ Error escribiendo asistencia_digital:", digId, syncError);
            }
          } else if (log.type === 'check_out') {
            try {
              // 1. Marcar el check_in previo como completado y CERRADO atómicamente (evita turnos fantasma)
              const qCheckIn = query(
                collection(db, "Asistencia"),
                where("employeeId", "==", log.employeeId),
                orderBy("timestamp", "desc"),
                limit(15)
              );
              const snapshotCheckIn = await getDocs(qCheckIn);
              const parentCheckInId = (log as any).parentCheckInId as string | undefined;
              const checkOutMs = Date.parse(timestamp);

              const targetCheckIn =
                (parentCheckInId ? snapshotCheckIn.docs.find(d => d.id === parentCheckInId) : undefined) ||
                snapshotCheckIn.docs.find(d => {
                  const data = d.data();
                  return data.type === 'check_in' && data.status !== 'completed' && data.estado !== 'CERRADO';
                });

              const closedIds = new Set<string>();
              if (targetCheckIn) {
                try {
                  await updateDoc(doc(db, 'Asistencia', targetCheckIn.id), {
                    status: 'completed',
                    estado: 'CERRADO',
                    endTime: timestamp,
                    horaSalidaReal: timestamp,
                    tipoCierre: (log as any).tipoCierre || 'MANUAL',
                  });
                  closedIds.add(targetCheckIn.id);
                  console.log("[SYNC TURNOS] ✅ check_in previo cerrado atómicamente:", targetCheckIn.id);
                } catch (updateErr) {
                  console.error("[SYNC TURNOS] ⚠️ Error actualizando check_in previo:", updateErr);
                }
              }

              // Sanear cualquier check_in zombi anterior del mismo trabajador (estado ABIERTO o status active)
              for (const d of snapshotCheckIn.docs) {
                if (closedIds.has(d.id)) continue;
                const data = d.data();
                if (data.type !== 'check_in') continue;
                const isStillOpenFlag = data.estado === 'ABIERTO' || data.status === 'active';
                const dMs = Date.parse(data.timestamp || '');
                if (isStillOpenFlag && (!Number.isNaN(checkOutMs) && !Number.isNaN(dMs) && dMs <= checkOutMs)) {
                  try {
                    await updateDoc(doc(db, 'Asistencia', d.id), {
                      status: 'completed',
                      estado: 'CERRADO',
                      ...(data.endTime ? {} : { endTime: timestamp }),
                    });
                    closedIds.add(d.id);
                    console.log("[SYNC TURNOS] 🧹 Turno fantasma previo saneado al cerrar:", d.id);
                  } catch (zombieErr) {
                    console.warn("[SYNC TURNOS] No se pudo sanear turno previo:", d.id, zombieErr);
                  }
                }
              }

              // 2. Eliminar pulso y marcar ticket en el día que corresponde a la jornada
              await deleteDoc(doc(db, 'asistencia_digital', digId));
              console.log("[SYNC TURNOS] ✅ asistencia_digital eliminado:", digId);
              
              const manualDocId = `manual_${log.employeeId}_${jornadaDate}`;
              await setDoc(doc(db, 'asistencia_manual', manualDocId), {
                employeeId: log.employeeId,
                siteId: siteId,           // FIX: campo crítico para lookup en ShiftManagement
                date: jornadaDate,
                status: 'presente',
                type: 'digital_checkout',
                updatedAt: Timestamp.fromDate(new Date())
              }, { merge: true });
              console.log("[SYNC TURNOS] ✅ asistencia_manual creado con éxito:", manualDocId);

              // Reflejar inmediatamente el cierre en el estado local de Zustand (evita rebote visual)
              if (closedIds.size > 0) {
                set((state) => ({
                  attendanceLogs: state.attendanceLogs.map(existing =>
                    closedIds.has(existing.id)
                      ? { ...existing, status: 'completed', estado: 'CERRADO', endTime: existing.endTime || timestamp }
                      : existing
                  )
                }));
              }
              
              // La sucursal asignada en el perfil del colaborador se conserva al terminar el turno:
              // no se limpia currentSiteId (antes se reseteaba a 0 y el trabajador desaparecía de Gestión de Turnos).
            } catch (syncError) {
              console.error("[SYNC TURNOS] ❌ Error en sincronización check_out:", digId, syncError);
            }
          }

          set((state) => ({ attendanceLogs: [newLogEntry, ...state.attendanceLogs] }));
        } catch (error) {
          console.error("Error saving attendance:", error);
          throw error;
        }
      },

      fetchAttendanceLogs: async () => {
        const { currentUser } = get();
        if (!currentUser) return;

        try {
          let q;
          if (currentUser.role === 'admin' || currentUser.role === 'mandante' || currentUser.role === 'rrhh') {
            // Admin/Mandante/RRHH: Últimos 200 logs globales
            q = query(collection(db, "Asistencia"), orderBy("timestamp", "desc"), limit(200));
          } else if (currentUser.role === 'supervisor') {
            // Supervisor debe usar Backend para asistencia por las reglas complejas de Firestore, 
            // en el estado inicial solo nos traemos los suyos propios para evitar el Permission Denied.
            q = query(
              collection(db, "Asistencia"),
              where("employeeId", "==", currentUser.uid),
              orderBy("timestamp", "desc"),
              limit(50)
            );
          } else {
            // Worker: Solo sus propios logs, últimos 50
            q = query(
              collection(db, "Asistencia"),
              where("employeeId", "==", currentUser.uid),
              orderBy("timestamp", "desc"),
              limit(50)
            );
          }
          const snapshot = await getDocs(q);
          const logs: AttendanceLog[] = [];
          snapshot.forEach(doc => logs.push({ ...doc.data(), id: doc.id } as AttendanceLog));
          set({ attendanceLogs: logs });

          // Ejecutar limpieza de turnos antiguos (>24h) de manera asíncrona
          if (currentUser.role === 'admin') {
            get().checkAndCloseStaleShifts();
          }
        } catch (error) { console.error("Error fetching attendance logs:", error); }
      },

      checkAndCloseStaleShifts: async () => {
        try {
          // OPTIMIZACIÓN: Solo buscar check_in no completados, limitado a 50
          // Antes: descargaba TODOS los check_in históricos sin límite
          const q = query(
            collection(db, "Asistencia"), 
            where("type", "==", "check_in"),
            where("status", "!=", "completed"),
            limit(50)
          );
          const snapshot = await getDocs(q);
          const now = new Date();
          const staleThreshold = 13 * 60 * 60 * 1000; // 13 horas (12h + 60m) en ms

          for (const docSnap of snapshot.docs) {
            const data = docSnap.data() as AttendanceLog;
            
            // Solo procesar si NO está completado
            if (data.status === 'completed') continue;

            const startTime = new Date(data.timestamp).getTime();
            
            if (now.getTime() - startTime > staleThreshold) {
              console.log(`Auto-cerrando turno stale para: ${data.employeeName || 'Usuario'}`);
              
              // 13 horas después del inicio como fin teórico (12h + 60m)
              const autoEndTime = new Date(startTime + staleThreshold).toISOString();
              
              await get().forceCloseAttendance(
                docSnap.id, 
                autoEndTime, 
                "Cierre automático: turno excedió 12 horas + 60 minutos de gracia",
                "cierre forzado"
              );
            }
          }
        } catch (e) {
          console.error("Error in checkAndCloseStaleShifts:", e);
        }
      },

      uploadAttendancePhoto: async (file, filename) => {
        const storageRef = ref(storage, `attendance/${filename}`);
        const metadata = {
          contentType: file.type || 'image/webp',
          ...STORAGE_CACHE_METADATA
        };
        await uploadBytes(storageRef, file, metadata);
        return await getDownloadURL(storageRef);
      },

      forceCloseAttendance: async (logId, endTimestamp, note, closureType) => {
        try {
          const forceCloseAttendanceValidated = httpsCallable(functions, 'forceCloseAttendanceValidated');
          const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(7)}`;
          
          await forceCloseAttendanceValidated({
            attendanceId: logId,
            requestId,
            note: note || ''
          });

          // Actualizar estado local (optimista/después del éxito)
          set(state => {
            const checkOutId = "att_out_" + Date.now(); // Aproximado para la UI, será sobreescrito en el próximo fetch real
            const originalLog = state.attendanceLogs.find(l => l.id === logId);
            const checkOutLog = originalLog ? {
              ...originalLog,
              id: checkOutId,
              type: 'check_out' as const,
              timestamp: endTimestamp,
              status: 'completed' as const,
            } : null;

            return {
              attendanceLogs: [
                ...(checkOutLog ? [checkOutLog] : []),
                ...state.attendanceLogs.map(log =>
                  log.id === logId ? { ...log, status: 'completed' as const, endTime: endTimestamp } : log
                )
              ]
            };
          });

        } catch (error: any) {
          console.error("Error force closing attendance:", error);
          throw new Error(error.message || "Error al forzar el cierre de asistencia.");
        }
      },



      getEmployeeByUserId: (uid) => get().employees.find(e => e.id === uid),

      uploadDocument: async (docData) => {
        const tempId = Date.now();
        const newDocEntry: Document = {
          id: tempId,
          employeeId: docData.employeeId,
          type: docData.type,
          fileName: docData.fileName,
          uploadDate: new Date().toISOString()
        };
        set((state) => ({ documents: [...state.documents, newDocEntry] }));
      },

      bulkAddEmployees: async (newEmployeesData) => {
        set({ isLoading: true });
        const batch = writeBatch(db);
        const { employees: existingEmployees } = get();

        const updatedEmployees = [...existingEmployees];
        let addedCount = 0;
        let updatedCount = 0;

        newEmployeesData.forEach((newData, idx) => {
          // Buscar si ya existe por RUT
          const existingIdx = updatedEmployees.findIndex(e => e.rut === newData.rut);

          if (existingIdx !== -1) {
            // ACTUALIZAR EXISTENTE
            const existingEmp = updatedEmployees[existingIdx];
            const updatedEmp = {
              ...existingEmp,
              // Campos solicitados específicamente para actualizar
              fechaInicioContrato: newData.fechaInicioContrato || existingEmp.fechaInicioContrato,
              fechaTerminoContrato: newData.fechaTerminoContrato || existingEmp.fechaTerminoContrato,
              fechaVencimientoOS10: newData.fechaVencimientoOS10 || existingEmp.fechaVencimientoOS10,
              codigo: newData.codigo || existingEmp.codigo,
              isActive: newData.isActive,
              // Opcional: actualizar otros campos si vienen en el excel y son relevantes
              cargo: newData.cargo || existingEmp.cargo,
              currentSiteId: newData.currentSiteId || existingEmp.currentSiteId,
            };

            updatedEmployees[existingIdx] = updatedEmp;
            const docRef = doc(db, 'Colaboradores', existingEmp.id);
            batch.update(docRef, {
              fechaInicioContrato: updatedEmp.fechaInicioContrato || null,
              fechaTerminoContrato: updatedEmp.fechaTerminoContrato || null,
              fechaVencimientoOS10: updatedEmp.fechaVencimientoOS10 || null,
              codigo: updatedEmp.codigo || null,
              isActive: updatedEmp.isActive,
              cargo: updatedEmp.cargo,
              currentSiteId: updatedEmp.currentSiteId || null
            });
            updatedCount++;
          } else {
            // AGREGAR NUEVO
            const tempId = "bulk-" + Date.now() + "-" + idx;
            const rutNorm = normalizeRut(newData.rut);
            const newEmp: Employee = {
              ...newData,
              id: tempId,
              role: 'worker',
              email: newData.email || `temp_${tempId}@ggss.cl`,
              isActive: newData.isActive,
              rutNormalized: rutNorm
            };
            updatedEmployees.push(newEmp);
            const docRef = doc(db, 'Colaboradores', tempId);
            batch.set(docRef, newEmp);
            if (rutNorm) {
              const indexRef = doc(db, 'RutIndex', rutNorm);
              batch.set(indexRef, {
                uid: tempId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
              }, { merge: true });
            }
            addedCount++;
          }
        });

        try {
          await batch.commit();
          set({ employees: updatedEmployees });
          get().showConfirmation({
            title: "Carga Masiva Completada",
            message: `Carga completada:\n- ${addedCount} nuevos colaboradores agregados.\n- ${updatedCount} colaboradores existentes actualizados.`,
            type: 'alert',
            onConfirm: () => {}
          });
        } catch (error) {
          console.error("Error bulk upsert:", error);
          get().showConfirmation({
            title: "Error",
            message: "Error en la carga masiva.",
            type: 'alert',
            onConfirm: () => {}
          });
        } finally {
          set({ isLoading: false });
        }
      },


      saveF30Comparison: (record) => {
        const newRecord = { ...record, id: Date.now(), timestamp: new Date().toISOString() };
        set(state => ({ f30History: [newRecord, ...state.f30History].slice(0, 12) }));
      },

      saveContractRecord: async (record) => {
        const id = "contract_" + Date.now();
        const newRecord: ContractRecord = { 
          ...record, 
          id, 
          timestamp: new Date().toISOString() 
        };
        try {
          await setDoc(doc(db, "HistoricoContratos", id), newRecord);
          set(state => ({ contractHistory: [newRecord, ...state.contractHistory].slice(0, 12) }));
        } catch (error) {
          console.error("Error saving contract record:", error);
        }
      },

      fetchContractHistory: async () => {
        try {
          const q = query(
            collection(db, "HistoricoContratos"), 
            orderBy("timestamp", "desc"), 
            limit(12)
          );
          const snapshot = await getDocs(q);
          const history: ContractRecord[] = [];
          snapshot.forEach(doc => {
            history.push({ ...doc.data(), id: doc.id } as ContractRecord);
          });
          set({ contractHistory: history });
        } catch (error) {
          console.error("Error fetching contract history:", error);
        }
      },

      createContrato: async (contratoData: Omit<Contrato, 'id'>) => {
        // Prevención de duplicados exactos en memoria para evitar reintentos / dobles clicks
        const incomingIsPartTime = isPartTimeContractType(contratoData.tipo);
        const existingDuplicate = get().contratos.find(c => 
          c.colaboradorId === contratoData.colaboradorId &&
          c.tipo === contratoData.tipo &&
          c.fechaInicio === contratoData.fechaInicio &&
          (c.fechaTermino || null) === (contratoData.fechaTermino || null) &&
          (!incomingIsPartTime || String(c.sucursalId || '0') === String(contratoData.sucursalId || '0')) &&
          c.estado !== 'anulado'
        );
        if (existingDuplicate) {
          console.warn('[createContrato] Contrato idéntico detectado, actualizando y retornando existente:', existingDuplicate.id);
          if (contratoData.documentoId || contratoData.googleDriveUrl || contratoData.estadoDocumental || contratoData.sueldoBase) {
            await get().updateContrato(existingDuplicate.id, contratoData);
          }
          return existingDuplicate.id;
        }

        const prevActiveList = get().contratos.filter(c =>
          c.colaboradorId === contratoData.colaboradorId &&
          shouldSupersedeContract(c, contratoData)
        );
        const maxPrevRenovacion = prevActiveList.reduce((max, c) => Math.max(max, c.numeroRenovacion || 1), 0);

        const id = `contrato_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const now = new Date().toISOString();
        const contrato: Contrato = { 
          ...contratoData, 
          id,
          ...(prevActiveList.length > 0 && !contratoData.numeroRenovacion ? {
            contratoAnteriorId: prevActiveList[0].id,
            numeroRenovacion: maxPrevRenovacion + 1
          } : {}),
          creadoEn: contratoData.creadoEn || now,
          modificadoEn: now,
          estadoDocumental: contratoData.estadoDocumental || (contratoData.documentoId ? 'firmado_digital' : 'no_adjunto'),
          origenRegistro: contratoData.origenRegistro || 'manual_aspro',
          estadoConciliacion: contratoData.estadoConciliacion || 'verificado'
        };

        try {
          const cleanedContrato = cleanFirestorePayload(contrato);
          await setDoc(doc(db, 'Contratos', id), cleanedContrato);

          if ((contrato.estado === 'vigente' || contrato.estado === 'pendiente_firma') && prevActiveList.length > 0) {
            await Promise.all(prevActiveList.map(prev =>
              updateDoc(doc(db, 'Contratos', prev.id), {
                estado: 'renovado',
                contratoSiguienteId: id,
                modificadoEn: now
              }).catch(e => console.warn('[createContrato] Error marcando contrato previo como renovado:', e))
            ));
          }
          
          // Sincronizar con Colaboradores solo si es vigente/pendiente Y no es un Part-Time paralelo a un contrato principal activo
          const skipEmpSyncForPartTime =
            incomingIsPartTime &&
            hasActivePrimaryContract(get().contratos, contrato.colaboradorId, undefined, id);

          if ((contrato.estado === 'vigente' || contrato.estado === 'pendiente_firma') && !skipEmpSyncForPartTime) {
            try {
              const empRef = doc(db, 'Colaboradores', contrato.colaboradorId);
              const hasValidSite = contrato.sucursalId && String(contrato.sucursalId) !== '0';
              const parsedSiteId = hasValidSite
                ? (isNaN(Number(contrato.sucursalId)) ? contrato.sucursalId : Number(contrato.sucursalId))
                : undefined;
              const updateEmpPayload: any = {
                fechaInicioContrato: contrato.fechaInicio,
                tipoContrato: contrato.tipo as any,
                ...(parsedSiteId !== undefined ? { currentSiteId: parsedSiteId } : {})
              };
              if (contrato.fechaTermino) {
                updateEmpPayload.fechaTerminoContrato = contrato.fechaTermino;
              } else {
                updateEmpPayload.fechaTerminoContrato = deleteField();
              }
              await updateDoc(empRef, updateEmpPayload);
              set(state => ({
                employees: state.employees.map(e => e.id === contrato.colaboradorId ? { 
                  ...e, 
                  fechaInicioContrato: contrato.fechaInicio,
                  fechaTerminoContrato: contrato.fechaTermino || undefined,
                  tipoContrato: contrato.tipo as any,
                  ...(parsedSiteId !== undefined ? { currentSiteId: parsedSiteId as any } : {})
                } : e)
              }));
            } catch (syncErr) {
              console.warn('[createContrato] Advertencia sincronizando Colaboradores:', syncErr);
            }
          }

          const prevIds = new Set(prevActiveList.map(p => p.id));
          set(state => ({
            contratos: [
              contrato,
              ...state.contratos.map(c =>
                (contrato.estado === 'vigente' || contrato.estado === 'pendiente_firma') && prevIds.has(c.id)
                  ? { ...c, estado: 'renovado' as const, contratoSiguienteId: id, modificadoEn: now }
                  : c
              )
            ]
          }));
          console.log('[createContrato] Contrato creado en Firestore:', id);
          return id;
        } catch (error) {
          console.error('[createContrato] Error al crear contrato operativo:', error);
          throw error;
        }
      },

      updateContrato: async (id: string, data: Partial<Contrato>) => {
        try {
          const now = new Date().toISOString();
          const updateData = cleanFirestorePayload({ ...data, modificadoEn: now });
          await updateDoc(doc(db, 'Contratos', id), updateData as any);

          set(state => ({
            contratos: state.contratos.map(c => c.id === id ? { ...c, ...updateData } : c)
          }));

          const updatedContract = get().contratos.find(c => c.id === id);
          const skipEmpSyncForPartTime =
            !!updatedContract &&
            isPartTimeContractType(updatedContract.tipo) &&
            hasActivePrimaryContract(get().contratos, updatedContract.colaboradorId, undefined, id);

          if (updatedContract && (updatedContract.estado === 'vigente' || updatedContract.estado === 'pendiente_firma') && !skipEmpSyncForPartTime) {
            try {
              const empRef = doc(db, 'Colaboradores', updatedContract.colaboradorId);
              const hasValidSite = updatedContract.sucursalId && String(updatedContract.sucursalId) !== '0';
              const parsedSiteId = hasValidSite
                ? (isNaN(Number(updatedContract.sucursalId)) ? updatedContract.sucursalId : Number(updatedContract.sucursalId))
                : undefined;
              const updateEmpPayload: any = {
                fechaInicioContrato: updatedContract.fechaInicio,
                tipoContrato: updatedContract.tipo as any,
                ...(parsedSiteId !== undefined ? { currentSiteId: parsedSiteId } : {})
              };
              if (updatedContract.fechaTermino) {
                updateEmpPayload.fechaTerminoContrato = updatedContract.fechaTermino;
              } else {
                updateEmpPayload.fechaTerminoContrato = deleteField();
              }
              await updateDoc(empRef, updateEmpPayload);
              set(state => ({
                employees: state.employees.map(e => e.id === updatedContract.colaboradorId ? { 
                  ...e, 
                  fechaInicioContrato: updatedContract.fechaInicio,
                  fechaTerminoContrato: updatedContract.fechaTermino || undefined,
                  tipoContrato: updatedContract.tipo as any,
                  ...(parsedSiteId !== undefined ? { currentSiteId: parsedSiteId as any } : {})
                } : e)
              }));
            } catch (syncErr) {
              console.warn('[updateContrato] Advertencia sincronizando Colaboradores:', syncErr);
            }
          }
        } catch (error) {
          console.error('[updateContrato] Error actualizando contrato:', error);
          throw error;
        }
      },

      renewContrato: async (contratoAnteriorId: string, nuevoContratoData: Omit<Contrato, 'id' | 'contratoAnteriorId' | 'numeroRenovacion'>) => {
        const contratoAnterior = get().contratos.find(c => c.id === contratoAnteriorId);
        const newId = `contrato_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const now = new Date().toISOString();
        const numeroRenovacion = ((contratoAnterior?.numeroRenovacion) || 1) + 1;

        const nuevoContrato: Contrato = {
          ...nuevoContratoData,
          id: newId,
          contratoAnteriorId,
          numeroRenovacion,
          estado: nuevoContratoData.estado || 'vigente',
          creadoEn: now,
          modificadoEn: now,
          estadoDocumental: nuevoContratoData.estadoDocumental || (nuevoContratoData.documentoId ? 'firmado_digital' : 'no_adjunto'),
          origenRegistro: nuevoContratoData.origenRegistro || 'manual_aspro',
          estadoConciliacion: nuevoContratoData.estadoConciliacion || 'verificado'
        };

        try {
          // 1. Guardar nuevo contrato
          const cleanedNuevoContrato = cleanFirestorePayload(nuevoContrato);
          await setDoc(doc(db, 'Contratos', newId), cleanedNuevoContrato);

          // 2. Transicionar contrato previo a 'renovado'
          await updateDoc(doc(db, 'Contratos', contratoAnteriorId), {
            estado: 'renovado',
            contratoSiguienteId: newId,
            modificadoEn: now
          });

          // 3. Sincronizar colaborador con las nuevas fechas activas (respetando prioridad si es Part-Time paralelo a principal)
          const skipEmpSyncForPartTime =
            isPartTimeContractType(nuevoContrato.tipo) &&
            hasActivePrimaryContract(get().contratos, nuevoContrato.colaboradorId, undefined, newId);

          if (!skipEmpSyncForPartTime) {
          try {
            const empRef = doc(db, 'Colaboradores', nuevoContrato.colaboradorId);
            const hasValidSite = nuevoContrato.sucursalId && String(nuevoContrato.sucursalId) !== '0';
            const parsedSiteId = hasValidSite
              ? (isNaN(Number(nuevoContrato.sucursalId)) ? nuevoContrato.sucursalId : Number(nuevoContrato.sucursalId))
              : undefined;
            const updateEmpPayload: any = {
              fechaInicioContrato: nuevoContrato.fechaInicio,
              tipoContrato: nuevoContrato.tipo as any,
              ...(parsedSiteId !== undefined ? { currentSiteId: parsedSiteId } : {})
            };
            if (nuevoContrato.fechaTermino) {
              updateEmpPayload.fechaTerminoContrato = nuevoContrato.fechaTermino;
            } else {
              updateEmpPayload.fechaTerminoContrato = deleteField();
            }
            await updateDoc(empRef, updateEmpPayload);
            set(state => ({
              employees: state.employees.map(e => e.id === nuevoContrato.colaboradorId ? { 
                ...e, 
                fechaInicioContrato: nuevoContrato.fechaInicio,
                fechaTerminoContrato: nuevoContrato.fechaTermino || undefined,
                tipoContrato: nuevoContrato.tipo as any,
                ...(parsedSiteId !== undefined ? { currentSiteId: parsedSiteId as any } : {})
              } : e)
            }));
          } catch (syncErr) {
            console.warn('[renewContrato] Advertencia sincronizando Colaboradores:', syncErr);
          }
          }

          // 4. Actualizar estado local
          set(state => ({
            contratos: [
              nuevoContrato,
              ...state.contratos.map(c => c.id === contratoAnteriorId ? { ...c, estado: 'renovado' as const, contratoSiguienteId: newId, modificadoEn: now } : c)
            ]
          }));

          return newId;
        } catch (error) {
          console.error('[renewContrato] Error en renovación de contrato:', error);
          throw error;
        }
      },

      linkDocumentToContract: async (contratoId: string, documentoId: string, estadoDocumental: import('../types/phase1').EstadoDocumental = 'firmado_digital', observaciones?: string) => {
        try {
          const now = new Date().toISOString();
          const updatePayload: any = cleanFirestorePayload({
            documentoId,
            estadoDocumental,
            modificadoEn: now,
            ...(observaciones && observaciones.trim() ? { observacionesDocumento: observaciones.trim() } : {})
          });
          await updateDoc(doc(db, 'Contratos', contratoId), updatePayload);

          set(state => ({
            contratos: state.contratos.map(c => c.id === contratoId ? { ...c, ...updatePayload } : c)
          }));
        } catch (error) {
          console.error('[linkDocumentToContract] Error vinculando documento:', error);
          throw error;
        }
      },

      fetchContratos: async (filtros?: { colaboradorId?: string; estado?: string; limit?: number }) => {
        try {
          let q: any = collection(db, "Contratos");
          if (filtros?.colaboradorId) {
            q = query(q, where('colaboradorId', '==', filtros.colaboradorId));
          }
          if (filtros?.estado) {
            q = query(q, where('estado', '==', filtros.estado));
          }
          if (filtros?.limit) {
            if (!filtros?.colaboradorId && !filtros?.estado) {
              // Si se solicita límite global, priorizar los contratos más recientes por ID en vez de truncar los nuevos
              q = query(q, orderBy(documentId(), 'desc'), limit(filtros.limit));
            } else {
              q = query(q, limit(filtros.limit));
            }
          }
          // Para RRHH, cargamos solo los contratos requeridos en el dashboard
          const snapshot = await getDocs(q);
          const contratos: Contrato[] = [];
          snapshot.forEach(doc => {
            contratos.push({ ...(doc.data() as any), id: doc.id } as Contrato);
          });
          set({ contratos });
        } catch (error) {
          console.error("Error fetching contratos:", error);
        }
      },

      // --- SITE ACTIONS (Igual que antes pero con v9) ---
      addSite: async (site) => {
        const tempId = Date.now();
        const newSite: Site = {
          id: tempId,
          cargosFijos: site.cargosFijos && site.cargosFijos.length > 0 ? site.cargosFijos : ['Chaleco Anticorte'],
          horario: site.horario || { inicio: '07:30', termino: '19:30' },
          ...site
        };
        set(state => ({ sites: [...state.sites, newSite] }));
        try {
          await setDoc(doc(db, 'Sucursales', String(tempId)), newSite);
        } catch (error) {
          console.error("Error adding site:", error);
        }
      },

      updateSite: async (id, siteData) => {
        set(state => ({
          sites: state.sites.map(s => s.id === id ? { ...s, ...siteData } : s)
        }));
        try {
          const docRef = doc(db, 'Sucursales', String(id));
          // @ts-ignore
          await updateDoc(docRef, siteData);
        } catch (error) {
          console.error("Error updating site:", error);
        }
      },

      deleteSite: async (id) => {
        set((state) => ({ sites: state.sites.filter(s => s.id !== id) }));
        try {
          await deleteDoc(doc(db, 'Sucursales', String(id)));
        } catch (error) {
          console.error("Error deleting site from DB:", error);
        }
      },

      bulkAddSites: async (newSites) => {
        set({ isLoading: true });
        const batch = writeBatch(db);
        const sitesToAdd: Site[] = [];

        newSites.forEach((s, idx) => {
          const tempId = Date.now() + idx;
          const site = {
            id: tempId,
            cargosFijos: s.cargosFijos && s.cargosFijos.length > 0 ? s.cargosFijos : ['Chaleco Anticorte'],
            horario: s.horario || { inicio: '07:30', termino: '19:30' },
            ...s
          };
          sitesToAdd.push(site);
          const docRef = doc(db, 'Sucursales', String(tempId));
          batch.set(docRef, site);
        });

        try {
          await batch.commit();
          set(state => ({ sites: [...state.sites, ...sitesToAdd] }));
        } catch (error) {
          console.error("Error bulk adding sites:", error);
        } finally {
          set({ isLoading: false });
        }
      },

      toggleSiteStatus: async (id) => {
        const site = get().sites.find(s => s.id === id);
        if (!site) return;
        const newStatus = !site.active;

        set((state) => ({
          sites: state.sites.map(s => s.id === id ? { ...s, active: newStatus } : s)
        }));

        try {
          const docRef = doc(db, 'Sucursales', String(id));
          await updateDoc(docRef, { active: newStatus });
        } catch (error) {
          console.error("Error updating site status:", error);
        }
      },

      // --- DAILY PAYMENTS ACTIONS ---
      fetchDailyPayments: async () => {
        set({ isLoading: true });
        try {
          // OPTIMIZACIÓN: Limitar a 200 registros más recientes
          const q = query(collection(db, "TurnosDiarios"), orderBy("createdAt", "desc"), limit(200));
          const snapshot = await getDocs(q);
          const payments: DailyPayment[] = [];
          snapshot.forEach(doc => {
            payments.push({ ...doc.data(), id: doc.id } as DailyPayment);
          });
          payments.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

          set({ dailyPayments: payments });
        } catch (error) {
          console.error("Error fetching daily payments:", error);
        } finally {
          set({ isLoading: false });
        }
      },

      addDailyPayment: async (paymentData) => {
        set({ isLoading: true });
        try {
          const { currentUser } = get();
          const newPayment: DailyPayment = {
            id: "dp_" + Date.now(),
            status: 'PENDING',
            ...paymentData,
            createdAt: new Date().toISOString(),
            createdBy: currentUser?.uid || 'unknown',
            createdByName: currentUser?.email || 'Admin'
          };

          if (!newPayment.monthPeriod) {
            newPayment.monthPeriod = new Date().toISOString().slice(0, 7);
          }

          // Sanitizar para evitar errores de Firebase con 'undefined'
          Object.keys(newPayment).forEach(key => {
            if ((newPayment as any)[key] === undefined) {
              delete (newPayment as any)[key];
            }
          });

          const docRef = doc(db, "TurnosDiarios", newPayment.id);
          await setDoc(docRef, newPayment);

          set(state => ({ dailyPayments: [newPayment, ...state.dailyPayments] }));
        } catch (error) {
          console.error("Error adding daily payment:", error);
          throw error;
        } finally {
          set({ isLoading: false });
        }
      },

      updateDailyPayment: async (id: string, data: Partial<DailyPayment>) => {
        set(state => ({
          dailyPayments: state.dailyPayments.map(p => p.id === id ? { ...p, ...data } : p)
        }));
        try {
          const docRef = doc(db, "TurnosDiarios", id);
          // @ts-ignore
          await updateDoc(docRef, data);
        } catch (error) {
          console.error("Error updating daily payment:", error);
        }
      },

      markPaymentAsPaid: async (id, paidBy) => {
        const paidAt = new Date().toISOString();
        set(state => ({
          dailyPayments: state.dailyPayments.map(p => p.id === id ? { ...p, status: 'PAID', paidAt, paidBy } : p)
        }));
        try {
          const docRef = doc(db, "TurnosDiarios", id);
          await updateDoc(docRef, { status: 'PAID', paidAt, paidBy });
        } catch (error) {
          console.error("Error marking payment as paid:", error);
        }
      },

      deleteDailyPayment: async (id) => {
        set(state => ({
          dailyPayments: state.dailyPayments.filter(p => p.id !== id)
        }));
        try {
          const docRef = doc(db, "TurnosDiarios", id);
          await deleteDoc(docRef);
        } catch (error) {
          console.error("Error deleting daily payment:", error);
        }
      },

      bulkMarkAsPaid: async (ids, paidBy) => {
        const paidAt = new Date().toISOString();
        const batch = writeBatch(db);

        set(state => ({
          dailyPayments: state.dailyPayments.map(p =>
            ids.includes(p.id) ? { ...p, status: 'PAID', paidAt, paidBy } : p
          )
        }));

        try {
          ids.forEach(id => {
            const docRef = doc(db, "TurnosDiarios", id);
            batch.update(docRef, { status: 'PAID', paidAt, paidBy });
          });
          await batch.commit();
        } catch (error) {
          console.error("Error in bulk marking as paid:", error);
          throw error;
        }
      },

      // --- ADVANCES ACTIONS ---
      fetchAdvances: async () => {
        set({ isLoading: true });
        try {
          // OPTIMIZACIÓN: Limitar a 200 registros más recientes
          const q = query(collection(db, "Anticipos"), orderBy("createdAt", "desc"), limit(200));
          const snapshot = await getDocs(q);
          const advances: Advance[] = [];
          snapshot.forEach(doc => {
            advances.push({ ...doc.data(), id: doc.id } as Advance);
          });
          advances.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          set({ advances });
        } catch (error) {
          console.error("Error fetching advances:", error);
        } finally {
          set({ isLoading: false });
        }
      },

      addAdvances: async (advancesArr: Omit<Advance, 'id' | 'createdAt' | 'status'>[]) => {
        set({ isLoading: true });
        const batch = writeBatch(db);
        const createdAt = new Date().toISOString();
        const newAdvances: Advance[] = [];

        advancesArr.forEach((adv: Omit<Advance, 'id' | 'createdAt' | 'status'>) => {
          const id = "adv_" + Date.now() + "_" + Math.random().toString(36).substr(2, 9);
          const newAdv: Advance = {
            id,
            ...adv,
            status: 'PENDING',
            createdAt,
          };
          newAdvances.push(newAdv);

          // Sanitizar para evitar errores de Firebase con 'undefined'
          Object.keys(newAdv).forEach(key => {
            if ((newAdv as any)[key] === undefined) {
              delete (newAdv as any)[key];
            }
          });
          const docRef = doc(db, "Anticipos", id);
          batch.set(docRef, newAdv);
        });

        try {
          await batch.commit();
          set(state => ({ advances: [...newAdvances, ...state.advances] }));
        } catch (error) {
          console.error("Error adding advances:", error);
          throw error;
        } finally {
          set({ isLoading: false });
        }
      },

      deleteAdvance: async (id: string) => {
        set(state => ({ advances: state.advances.filter(a => a.id !== id) }));
        try {
          await deleteDoc(doc(db, "Anticipos", id));
        } catch (error) {
          console.error("Error deleting advance:", error);
        }
      },

      markAdvanceAsPaid: async (id: string) => {
        set(state => ({
          advances: state.advances.map(a => a.id === id ? { ...a, status: 'PAID' } : a)
        }));
        try {
          const docRef = doc(db, "Anticipos", id);
          await updateDoc(docRef, { status: 'PAID' });
        } catch (error) {
          console.error("Error marking advance as paid:", error);
        }
      },

      bulkMarkAdvancesAsPaid: async (ids: string[]) => {
        const batch = writeBatch(db);
        set(state => ({
          advances: state.advances.map(a => ids.includes(a.id) ? { ...a, status: 'PAID' } : a)
        }));
        try {
          ids.forEach(id => {
            const docRef = doc(db, "Anticipos", id);
            batch.update(docRef, { status: 'PAID' });
          });
          await batch.commit();
        } catch (error) {
          console.error("Error bulk marking advances as paid:", error);
          throw error;
        }
      },

      // --- SUPERVISOR MANAGEMENT ACTIONS ---
      fetchSupervisorTasks: async () => {
        const { currentUser } = get();
        if (!currentUser) return;

        try {
          let q;
          if (currentUser.role === 'admin') {
            // Admins can see all tasks to manage them
            // OPTIMIZACIÓN: Limitar a 100 tareas para admin
            q = query(collection(db, "SupervisorTasks"), limit(100));
          } else {
            // Supervisors only see tasks assigned to them
            q = query(collection(db, "SupervisorTasks"), where("supervisorId", "==", currentUser.uid));
          }
          const snapshot = await getDocs(q);
          const tasks: SupervisorTask[] = [];
          snapshot.forEach(doc => tasks.push({ ...doc.data(), id: doc.id } as SupervisorTask));
          set({ supervisorTasks: tasks });
        } catch (error) { console.error("Error fetching supervisor tasks:", error); }
      },

      addSupervisorTask: async (task) => {
        const id = "task_" + Date.now();
        const newTask: SupervisorTask = {
          ...task,
          id,
          status: 'PENDING',
          createdAt: new Date().toISOString(),
        };
        try {
          await setDoc(doc(db, "SupervisorTasks", id), newTask);
          set(state => ({ supervisorTasks: [newTask, ...state.supervisorTasks] }));
        } catch (error) { console.error(error); }
      },

      updateSupervisorTask: async (id, data) => {
        try {
          const docRef = doc(db, "SupervisorTasks", id);
          await updateDoc(docRef, data);
          set(state => ({
            supervisorTasks: state.supervisorTasks.map(t => t.id === id ? { ...t, ...data } : t)
          }));
        } catch (error) { console.error(error); }
      },

      deleteSupervisorTask: async (id) => {
        try {
          await deleteDoc(doc(db, "SupervisorTasks", id));
          set(state => ({
            supervisorTasks: state.supervisorTasks.filter(t => t.id !== id)
          }));
        } catch (error) { console.error(error); }
      },

      fetchChecklistTemplates: async () => {
        try {
          // OPTIMIZACIÓN: Limitar a 50 templates
          const snapshot = await getDocs(query(collection(db, "ChecklistTemplates"), limit(50)));
          const templates: ChecklistTemplate[] = [];
          snapshot.forEach(doc => templates.push({ ...doc.data(), id: doc.id } as ChecklistTemplate));
          set({ checklistTemplates: templates });
        } catch (error) { console.error(error); }
      },

      addChecklistTemplate: async (template) => {
        const id = "temp_" + Date.now();
        const newTemplate: ChecklistTemplate = {
          ...template,
          id,
          createdAt: new Date().toISOString(),
        };
        try {
          await setDoc(doc(db, "ChecklistTemplates", id), newTemplate);
          set(state => ({ checklistTemplates: [newTemplate, ...state.checklistTemplates] }));
        } catch (error) { console.error(error); }
      },

      deleteChecklistTemplate: async (id) => {
        try {
          await deleteDoc(doc(db, "ChecklistTemplates", id));
          set(state => ({
            checklistTemplates: state.checklistTemplates.filter(t => t.id !== id)
          }));
        } catch (error) { console.error(error); }
      },

      fetchResignationRequests: async () => {
        const { currentUser } = get();
        if (!currentUser) return;

        try {
          let q;
          if (currentUser.role === 'admin') {
            // OPTIMIZACIÓN: Limitar a 50 solicitudes para admin
            q = query(collection(db, "ResignationRequests"), orderBy("createdAt", "desc"), limit(50));
          } else {
            q = query(
              collection(db, "ResignationRequests"),
              where("supervisorId", "==", currentUser.uid),
              orderBy("createdAt", "desc")
            );
          }
          const snapshot = await getDocs(q);
          const requests: ResignationRequest[] = [];
          snapshot.forEach(doc => requests.push({ ...doc.data(), id: doc.id } as ResignationRequest));
          set({ resignationRequests: requests });
        } catch (error) { console.error("Error fetching resignation requests:", error); }
      },

      addResignationRequest: async (requestData) => {
        const id = "res_" + Date.now();
        const newRequest: ResignationRequest = {
          ...requestData,
          id,
          status: 'NEW',
          createdAt: new Date().toISOString(),
        };
        try {
          await setDoc(doc(db, "ResignationRequests", id), newRequest);
          set(state => ({ resignationRequests: [newRequest, ...state.resignationRequests] }));
        } catch (error) { console.error(error); }
      },

      updateResignationRequestStatus: async (id, status) => {
        try {
          const docRef = doc(db, "ResignationRequests", id);
          await updateDoc(docRef, { status });
          set(state => ({
            resignationRequests: state.resignationRequests.map(r => r.id === id ? { ...r, status } : r)
          }));
        } catch (error) { console.error(error); }
      },

      deleteResignationRequest: async (id) => {
        try {
          await deleteDoc(doc(db, "ResignationRequests", id));
          set(state => ({
            resignationRequests: state.resignationRequests.filter(r => r.id !== id)
          }));
        } catch (error) { console.error(error); }
      },

      fetchRecurringTasks: async () => {
        const { currentUser } = get();
        if (!currentUser) return;

        try {
          let q;
          if (currentUser.role === 'admin') {
            // OPTIMIZACIÓN: Limitar a 50 tareas recurrentes para admin
            q = query(collection(db, "RecurringSupervisorTasks"), limit(50));
          } else {
            q = query(collection(db, "RecurringSupervisorTasks"), where("supervisorId", "==", currentUser.uid));
          }
          const snapshot = await getDocs(q);
          const tasks: RecurringSupervisorTask[] = [];
          snapshot.forEach(doc => tasks.push({ ...doc.data(), id: doc.id } as RecurringSupervisorTask));
          set({ recurringSupervisorTasks: tasks });
        } catch (error) { console.error(error); }
      },

      fetchSubTasks: async () => {
        const { currentUser } = get();
        if (!currentUser) return;

        try {
          let q;
          if (currentUser.role === 'admin') {
            // OPTIMIZACIÓN: Limitar a 100 subtareas para admin
            q = query(collection(db, "SupervisorSubTasks"), limit(100));
          } else {
            q = query(collection(db, "SupervisorSubTasks"), where("supervisorId", "==", currentUser.uid));
          }
          const snapshot = await getDocs(q);
          const tasks: SupervisorSubTask[] = [];
          snapshot.forEach(doc => tasks.push({ ...doc.data(), id: doc.id } as SupervisorSubTask));
          set({ supervisorSubTasks: tasks });
        } catch (error) { console.error(error); }
      },

      addRecurringTask: async (taskData) => {
        const id = "rec_" + Date.now();
        const newTask: RecurringSupervisorTask = { ...taskData, id, createdAt: new Date().toISOString() };
        try {
          await setDoc(doc(db, "RecurringSupervisorTasks", id), newTask);
          set(state => ({ recurringSupervisorTasks: [newTask, ...state.recurringSupervisorTasks] }));
        } catch (error) { console.error(error); }
      },

      deleteRecurringTask: async (id) => {
        try {
          await deleteDoc(doc(db, "RecurringSupervisorTasks", id));
          set(state => ({ recurringSupervisorTasks: state.recurringSupervisorTasks.filter(t => t.id !== id) }));
        } catch (error) { console.error(error); }
      },

      toggleRecurringTask: async (id, active) => {
        try {
          await updateDoc(doc(db, "RecurringSupervisorTasks", id), { active });
          set(state => ({
            recurringSupervisorTasks: state.recurringSupervisorTasks.map(t => t.id === id ? { ...t, active } : t)
          }));
        } catch (error) { console.error(error); }
      },

      addSupervisorSubTask: async (taskData) => {
        const id = "sub_" + Date.now();
        const newTask: SupervisorSubTask = { ...taskData, id, createdAt: new Date().toISOString() };
        try {
          await setDoc(doc(db, "SupervisorSubTasks", id), newTask);
          set(state => ({ supervisorSubTasks: [newTask, ...state.supervisorSubTasks] }));
        } catch (error) { console.error(error); }
      },

      updateSupervisorSubTask: async (id, status) => {
        try {
          await updateDoc(doc(db, "SupervisorSubTasks", id), { status });
          set(state => ({
            supervisorSubTasks: state.supervisorSubTasks.map(t => t.id === id ? { ...t, status } : t)
          }));
        } catch (error) { console.error(error); }
      },

      deleteSupervisorSubTask: async (id) => {
        try {
          await deleteDoc(doc(db, "SupervisorSubTasks", id));
          set(state => ({ supervisorSubTasks: state.supervisorSubTasks.filter(t => t.id !== id) }));
        } catch (error) { console.error(error); }
      },

      // --- BOARD NOTE ACTIONS ---
      fetchBoardNotes: async () => {
        const { currentUser } = get();
        if (!currentUser) return;

        try {
          // Las notas son privadas para cada cuenta (Admin o Supervisor)
          // OPTIMIZACIÓN: Limitar a 50 notas
          const q = query(collection(db, "BoardNotes"), where("createdBy", "==", currentUser.uid), limit(50));
          const snapshot = await getDocs(q);
          const notes: BoardNote[] = [];
          snapshot.forEach(doc => notes.push({ ...doc.data(), id: doc.id } as BoardNote));
          notes.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          set({ boardNotes: notes });
        } catch (error) { console.error("Error fetching board notes:", error); }
      },

      addBoardNote: async (noteData) => {
        const id = "note_" + Date.now();
        const now = new Date().toISOString();
        const newNote: BoardNote = {
          ...noteData,
          id,
          createdAt: now,
          updatedAt: now,
        };
        try {
          await setDoc(doc(db, "BoardNotes", id), newNote);
          set(state => ({ boardNotes: [newNote, ...state.boardNotes] }));
        } catch (error) { console.error("Error adding board note:", error); }
      },

      updateBoardNote: async (id, data) => {
        const now = new Date().toISOString();
        const updateData = { ...data, updatedAt: now };
        try {
          const docRef = doc(db, "BoardNotes", id);
          await updateDoc(docRef, updateData);
          set(state => ({
            boardNotes: state.boardNotes.map(n => n.id === id ? { ...n, ...updateData } : n)
          }));
        } catch (error) { console.error("Error updating board note:", error); }
      },

      deleteBoardNote: async (id) => {
        try {
          await deleteDoc(doc(db, "BoardNotes", id));
          set(state => ({ boardNotes: state.boardNotes.filter(n => n.id !== id) }));
        } catch (error) { console.error("Error deleting board note:", error); }
      },

      // --- UI ACTIONS ---
      showNotification: (message, type) => {
        const id = "notif_" + Date.now();
        set(state => ({
          notifications: [...state.notifications, { id, message, type }]
        }));
        setTimeout(() => {
          get().hideNotification(id);
        }, 8000);
      },

      hideNotification: (id) => {
        set(state => ({
          notifications: state.notifications.filter(n => n.id !== id)
        }));
      },

      showConfirmation: (config) => {
        set({ confirmation: config });
      },

      hideConfirmation: () => {
        set({ confirmation: null });
      },

      registerFCMToken: async (employeeId, token) => {
        try {
          // Asignación exclusiva (server-side): quita el token de cualquier otro colaborador
          try {
            await httpsCallable(functions, 'registerFcmToken')({ token });
            localStorage.setItem('ggss_fcm_token', token);
            return;
          } catch (callableError) {
            console.warn('registerFcmToken callable falló, usando registro directo:', callableError);
            localStorage.setItem('ggss_fcm_token', token);
          }

          const docRef = doc(db, "Colaboradores", employeeId);
          const docSnap = await getDoc(docRef);
          
          if (!docSnap.exists()) return;

          const empData = docSnap.data();
          const currentTokens = empData.fcmTokens || [];
          
          if (!currentTokens.includes(token)) {
            const updatedTokens = [...currentTokens, token];
            await updateDoc(docRef, { fcmTokens: updatedTokens });
            set(state => ({
              employees: state.employees.map(e => e.id === employeeId ? { ...e, fcmTokens: updatedTokens } : e)
            }));
          }

        } catch (error) { console.error("Error registering token:", error); }
      },

      fetchGuardRounds: async () => {
        const { currentUser } = get();
        if (!currentUser) return;

        try {
          let q;
          if (currentUser.role === 'admin' || currentUser.role === 'supervisor' || currentUser.role === 'mandante') {
            q = query(collection(db, "Rondas"), orderBy("startTime", "desc"), limit(200));
          } else {
            q = query(
              collection(db, "Rondas"),
              where("workerId", "==", currentUser.uid),
              orderBy("startTime", "desc"),
              limit(30)
            );
          }
          const snapshot = await getDocs(q);
          const rounds: GuardRound[] = [];
          snapshot.forEach(doc => rounds.push({ ...doc.data(), id: doc.id } as GuardRound));
          set({ guardRounds: rounds });
        } catch (error) { console.error("Error fetching rounds:", error); }
      },

      addGuardRound: async (roundData) => {
        console.log("addGuardRound: Intentando guardar ronda en Firestore...", roundData);
        if (!roundData.workerId || !roundData.siteId) {
          console.error("addGuardRound: Datos insuficientes", roundData);
          throw new Error("Datos de trabajador o sucursal faltantes.");
        }

        const id = "round_" + Date.now();
        const newRound: GuardRound = {
          ...roundData,
          id,
          startTime: new Date().toISOString(),
          status: 'IN_PROGRESS',
        };
        try {
          // Sanitización preventiva para evitar errores de 'undefined' en Firebase
          Object.keys(newRound).forEach(key => {
            if ((newRound as any)[key] === undefined) {
              delete (newRound as any)[key];
            }
          });

          // Offline-First: Siempre encolar
          const currentUid = get().currentUser?.uid;
          if (!currentUid) throw new Error('No hay usuario autenticado para crear ronda.');
          await SyncQueueService.enqueue('ADD_ROUND', newRound, currentUid);
          console.log("addGuardRound: Ronda guardada en cola local con ID:", id);
          
          set(state => ({ guardRounds: [newRound, ...state.guardRounds] }));
          
          // Intentar procesar la cola si hay red
          get().processSyncQueue();
          
          return id;
        } catch (error: any) {
          console.error("addGuardRound: Error crítico al guardar en Firestore:", error);
          throw error;
        }
      },
      updateGuardRound: async (id, data) => {
        try {
          // Sanitizar datos para evitar errores de Firebase con 'undefined'
          const cleanData = { ...data };
          Object.keys(cleanData).forEach(key => {
            if ((cleanData as any)[key] === undefined) {
              delete (cleanData as any)[key];
            }
          });

          // Offline-First: Siempre encolar
          const currentUid = get().currentUser?.uid || 'offline';
          await SyncQueueService.enqueue('UPDATE_ROUND', { id, data: cleanData }, currentUid);

          set(state => ({
            guardRounds: state.guardRounds.map(r => r.id === id ? { ...r, ...cleanData } : r)
          }));

          // NOTE: processSyncQueue() is intentionally NOT called here.
          // GPS path updates during an active round are queued locally and
          // flushed only when the round is finalized (confirmStopRound).
          // This prevents mid-round Firestore onSnapshot events from
          // overwriting the local evidence counter.
        } catch (error) { console.error("Error updating round:", error); }
      },

      // --- LOAN ACTIONS ---
      fetchLoans: async () => {
        const { currentUser } = get();
        if (!currentUser) return;

        try {
          let q;
          if (currentUser.role === 'admin' || currentUser.role === 'supervisor') {
            // OPTIMIZACIÓN: Limitar a 100 préstamos para admin
            q = query(collection(db, "Prestamos"), orderBy("createdAt", "desc"), limit(100));
          } else {
            q = query(
              collection(db, "Prestamos"),
              where("employeeId", "==", currentUser.uid),
              orderBy("createdAt", "desc")
            );
          }
          const snapshot = await getDocs(q);
          const loans: Loan[] = [];
          snapshot.forEach(doc => loans.push({ ...doc.data(), id: doc.id } as Loan));
          set({ loans });
        } catch (error) { console.error("Error fetching loans:", error); }
      },

      addLoan: async (loanData) => {
        const id = "loan_" + Date.now();
        const newLoan: Loan = {
          ...loanData,
          id,
          status: 'PENDING',
          createdAt: new Date().toISOString(),
        };
        try {
          await setDoc(doc(db, "Prestamos", id), newLoan);
          set(state => ({ loans: [newLoan, ...state.loans] }));
        } catch (error) { console.error("Error adding loan:", error); }
      },

      updateLoan: async (id, data) => {
        try {
          const docRef = doc(db, "Prestamos", id);
          await updateDoc(docRef, data);
          set(state => ({
            loans: state.loans.map(l => l.id === id ? { ...l, ...data } : l)
          }));
        } catch (error) { console.error("Error updating loan:", error); }
      },

      deleteLoan: async (id) => {
        try {
          await deleteDoc(doc(db, "Prestamos", id));
          set(state => ({ loans: state.loans.filter(l => l.id !== id) }));
        } catch (error) { console.error("Error deleting loan:", error); }
      },

      uploadLoanPdf: async (file, filename) => {
        const storageRef = ref(storage, `loans/${filename}`);
        await uploadBytes(storageRef, file);
        return await getDownloadURL(storageRef);
      },

      uploadFile: async (file, path) => {
        try {
          console.log(`Zustand: Iniciando upload a ${path} (Type: ${file.type}, Size: ${file.size})...`);
          const storageRef = ref(storage, path);

          // Determinar contentType: priorizar file.type, pero usar extensión del path como respaldo
          // para evitar que Blobs sin tipo se suban como 'application/pdf'
          let contentType = file.type;
          if (!contentType || contentType === 'application/octet-stream') {
            const ext = path.split('.').pop()?.toLowerCase();
            if (ext === 'jpg' || ext === 'jpeg') contentType = 'image/jpeg';
            else if (ext === 'png') contentType = 'image/png';
            else if (ext === 'gif') contentType = 'image/gif';
            else if (ext === 'webp') contentType = 'image/webp';
            else if (ext === 'pdf') contentType = 'application/pdf';
            else contentType = 'application/octet-stream';
          }

          const metadata = { contentType, ...STORAGE_CACHE_METADATA };
          console.log(`Zustand: contentType resuelto: ${contentType} | Cache: immutable`);

          const snapshot = await uploadBytes(storageRef, file, metadata);
          console.log("Zustand: Upload exitoso, obteniendo URL...");

          const url = await getDownloadURL(snapshot.ref);
          console.log(`Zustand: URL obtenida: ${url}`);
          return url;
        } catch (error: any) {
          console.error("Zustand: Error detallado en uploadFile:", error);
          if (error.code === 'storage/unauthorized') {
            throw new Error("Privilegios insuficientes para subir a Firebase Storage. Verifica las reglas de seguridad.");
          }
          throw new Error(`Error de Firebase Storage: ${error.message}`);
        }
      },

      uploadBase64: async (data, path) => {
        try {
          const storageRef = ref(storage, path);
          if (data instanceof Blob) {
            const contentType = data.type || 'image/jpeg';
            const metadata = { contentType, ...STORAGE_CACHE_METADATA };
            const snapshot = await uploadBytes(storageRef, data, metadata);
            return await getDownloadURL(snapshot.ref);
          }

          console.log(`Zustand: Iniciando uploadBase64 a ${path}...`);
          // Detectar contentType dinámicamente del data URL (soporta WebP, JPEG, PNG)
          let contentType = 'image/jpeg';
          const match = data.match(/^data:(image\/\w+);/);
          if (match) contentType = match[1];
          const metadata = { contentType, ...STORAGE_CACHE_METADATA };
          const snapshot = await uploadString(storageRef, data, 'data_url', metadata);
          const url = await getDownloadURL(snapshot.ref);
          return url;
        } catch (error: any) {
          console.error("Zustand: Error detallado en uploadBase64:", error);
          throw new Error(`Error de Firebase Storage: ${error.message}`);
        }
      },

      // --- DIGITAL DOCUMENTS ACTIONS ---
      fetchDigitalDocuments: async () => {
        const { currentUser, unsubDigitalDocuments } = get();
        if (!currentUser) return;

        // Limpiar suscripción previa si existe
        if (unsubDigitalDocuments) unsubDigitalDocuments();

        try {
          let q;
          if (currentUser.role === 'admin') {
            // OPTIMIZACIÓN: Limitar a 100 documentos para admin
            q = query(collection(db, "documents"), orderBy("createdAt", "desc"), limit(100));
          } else {
            q = query(
              collection(db, "documents"),
              where("assignedTo", "==", currentUser.uid),
              orderBy("createdAt", "desc"),
              limit(100)
            );
          }

          const unsubscribe = onSnapshot(q, (snapshot: QuerySnapshot<DocumentData>) => {
            const docs: DigitalDocument[] = [];
            snapshot.forEach((doc) => docs.push({ ...doc.data(), id: doc.id } as DigitalDocument));
            set({ digitalDocuments: docs });
          }, (error) => {
            console.error("Error in digital documents listener:", error);
          });

          set({ unsubDigitalDocuments: unsubscribe });
        } catch (error) {
          console.error("Error setting up digital documents listener:", error);
        }
      },

      addDigitalDocument: async (docData) => {
        const id = (docData as any).id || `digdoc_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
        const newDoc: DigitalDocument = {
          ...docData,
          id,
          status: 'pending',
          createdAt: new Date().toISOString(),
        };
        Object.keys(newDoc).forEach((k) => {
          if ((newDoc as any)[k] === undefined) {
            delete (newDoc as any)[k];
          }
        });
        try {
          await setDoc(doc(db, "documents", id), newDoc);
          return id;
        } catch (error) { 
          console.error("Error adding digital document:", error); 
          throw error;
        }
      },

      signDigitalDocument: async (id, signedUrl, metadata, signedStoragePath?) => {
        const signedAt = new Date().toISOString();
        const updateData: Record<string, any> = {
          status: 'signed' as const,
          signedUrl,
          signedAt,
          metadata
        };
        // Guardar el path de Storage para que la Cloud Function pueda calcular el SHA-256
        // sin depender de la URL pública (que podría cambiar de formato).
        if (signedStoragePath) {
          updateData.signedStoragePath = signedStoragePath;
        }
        try {
          const docRef = doc(db, "documents", id);
          await updateDoc(docRef, updateData);

          try {
            const qContratos = query(collection(db, "Contratos"), where("documentoId", "==", id));
            const snapContratos = await getDocs(qContratos);
            const fechaFirmaReal = signedAt.split('T')[0];
            const contractUpdates: Promise<any>[] = [];
            const updatedContractIds = new Set<string>();

            snapContratos.forEach((cDoc) => {
              updatedContractIds.add(cDoc.id);
              contractUpdates.push(
                updateDoc(doc(db, "Contratos", cDoc.id), {
                  estadoDocumental: 'firmado_digital',
                  googleDriveUrl: signedUrl,
                  fechaFirmaReal,
                  modificadoEn: signedAt
                })
              );
            });

            if (contractUpdates.length > 0) {
              await Promise.all(contractUpdates);
              set(state => ({
                contratos: state.contratos.map(c =>
                  updatedContractIds.has(c.id) || c.documentoId === id
                    ? {
                        ...c,
                        estadoDocumental: 'firmado_digital' as const,
                        googleDriveUrl: signedUrl,
                        fechaFirmaReal,
                        modificadoEn: signedAt
                      }
                    : c
                )
              }));
            }
          } catch (syncContractErr) {
            console.warn("Advertencia sincronizando contrato firmado:", syncContractErr);
          }
        } catch (error) { console.error("Error signing digital document:", error); }
      },

      markDigitalDocumentsDownloaded: async (ids) => {
        const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
        if (uniqueIds.length === 0) return;

        const nowIso = new Date().toISOString();
        const actorUid = get().currentUser?.uid || '';

        // Actualización optimista inmediata en memoria
        set((state) => ({
          digitalDocuments: state.digitalDocuments.map((d) =>
            uniqueIds.includes(d.id)
              ? { ...d, downloadedByAdminAt: nowIso, downloadedByAdminUid: actorUid }
              : d
          ),
        }));

        try {
          const CHUNK_SIZE = 400;
          for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
            const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
            const batch = writeBatch(db);
            chunk.forEach((docId) => {
              batch.update(doc(db, 'documents', docId), {
                downloadedByAdminAt: nowIso,
                downloadedByAdminUid: actorUid,
              });
            });
            await batch.commit();
          }
        } catch (error) {
          console.warn('[markDigitalDocumentsDownloaded] No se pudo persistir marca de descarga:', error);
        }
      },

      deleteDigitalDocument: async (id) => {
        try {
          await deleteDoc(doc(db, "documents", id));
          // Ya no hacemos set manual porque onSnapshot se encarga
        } catch (error) { console.error("Error deleting digital document:", error); }
      },

      // --- VACATION ACTIONS ---
      fetchVacations: async () => {
        const { currentUser } = get();
        if (!currentUser) return;
        try {
          const q = query(collection(db, "Vacaciones"), orderBy("createdAt", "desc"));
          const snapshot = await getDocs(q);
          const vacs: Vacation[] = [];
          snapshot.forEach(doc => vacs.push({ ...doc.data(), id: doc.id } as Vacation));
          set({ vacations: vacs });
        } catch (error) {
          console.error("Error fetching vacations:", error);
        }
      },

      addVacation: async (vacationData) => {
        const id = "vac_" + Date.now();
        const newVacation: Vacation = {
          ...vacationData,
          id,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        try {
          await setDoc(doc(db, "Vacaciones", id), newVacation);
          
          // Auditar creación
          await setDoc(doc(db, "AuditoriaAcciones", `aud_${Date.now()}_${Math.random().toString(36).substring(7)}`), {
            actionType: "VACATION_CREATED",
            vacationId: id,
            employeeId: vacationData.employeeId,
            newStatus: vacationData.status,
            actorUid: vacationData.createdBy,
            timestamp: new Date().toISOString()
          });

          set((state) => ({ vacations: [newVacation, ...state.vacations] }));
        } catch (error) {
          console.error("Error adding vacation:", error);
          throw error;
        }
      },

      updateVacationStatus: async (id, newStatus, actorUid) => {
        try {
          const docRef = doc(db, "Vacaciones", id);
          const vac = get().vacations.find(v => v.id === id);
          if (!vac) return;
          
          const oldStatus = vac.status;
          const updateData: Partial<Vacation> = { 
            status: newStatus,
            updatedAt: new Date().toISOString()
          };
          if (newStatus === 'approved') {
            updateData.approvedAt = new Date().toISOString();
            updateData.approvedBy = actorUid;
          }

          await updateDoc(docRef, updateData);

          // Auditar cambio
          await setDoc(doc(db, "AuditoriaAcciones", `aud_${Date.now()}_${Math.random().toString(36).substring(7)}`), {
            actionType: "VACATION_STATUS_CHANGE",
            vacationId: id,
            employeeId: vac.employeeId,
            oldStatus,
            newStatus,
            actorUid,
            timestamp: new Date().toISOString()
          });

          set((state) => ({
            vacations: state.vacations.map(v => v.id === id ? { ...v, ...updateData } : v)
          }));
        } catch (error) {
          console.error("Error updating vacation status:", error);
          throw error;
        }
      },

      // ── Novedades ─────────────────────────────────────────────────────────
      fetchNovedades: async (siteIds?: string[]) => {
        try {
          let q;
          if (siteIds && siteIds.length > 0) {
            q = query(
              collection(db, 'novedades'),
              orderBy('timestamp', 'desc'),
              limit(200)
            );
          } else {
            q = query(collection(db, 'novedades'), orderBy('timestamp', 'desc'), limit(200));
          }
          const snapshot = await getDocs(q);
          const novedades: Novedad[] = [];
          snapshot.forEach(d => novedades.push({ ...d.data(), id: d.id } as Novedad));
          // Filter client-side if siteIds provided
          const filtered = siteIds && siteIds.length > 0
            ? novedades.filter(n => siteIds.includes(String(n.siteId)) || siteIds.includes(String((n as any).sucursalId)))
            : novedades;
          set({ novedades: filtered });
        } catch (error) {
          console.error('Error fetching novedades:', error);
        }
      },

      addNovedad: async (novedadData) => {
        const id = `nov_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const now = new Date().toISOString();
        const newNovedad: Novedad = {
          ...novedadData,
          id,
          createdAt: now,
        };
        try {
          await setDoc(doc(db, 'novedades', id), newNovedad);
          set((state) => ({ novedades: [newNovedad, ...state.novedades] }));
          return id;
        } catch (error) {
          console.error('Error adding novedad:', error);
          throw error;
        }
      },

      addRegistroNovedad: async (data) => {
        const registroId = `reg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        // Usar serverTimestamp-compatible placeholder para campos de tiempo.
        // El valor real lo escribe Firestore cuando el queue se procesa online.
        const now = new Date().toISOString();
        const firestorePayload: any = {
          ...data,
          id: registroId,
          fechaHoraServidor: now,   // Se sobreescribirá con serverTimestamp en processSyncQueue
          creadoEn: now,
          timestamp: data.fechaHoraDispositivo,
          siteId: data.sucursalId,
        };

        // ── 1. Encolar escritura en Firestore (offline-safe) ─────────────────
        const currentUid = get().currentUser?.uid;
        if (!currentUid) throw new Error('No hay usuario autenticado para crear novedad.');
        await SyncQueueService.enqueue('ADD_NOVEDAD', {
          registroId,
          data: firestorePayload,
        }, currentUid);

        // ── 2. Actualizar estado local inmediatamente (feedback visual) ──────
        // El campo _pendingSync desaparece tras la sincronización exitosa.
        set(state => ({
          novedades: [{ ...firestorePayload, _pendingSync: true }, ...(state.novedades || [])]
        }));

        // ── 3. Intentar sincronizar en background ────────────────────────────
        get().processSyncQueue();

        return registroId;
      },

      // ── Signature Templates ───────────────────────────────────────────────
      fetchSignatureTemplates: async () => {
        try {
          const q = query(collection(db, 'signatureTemplates'), orderBy('creadoEn', 'desc'));
          const snapshot = await getDocs(q);
          const templates: SignatureTemplate[] = [];
          snapshot.forEach(d => templates.push({ ...d.data(), id: d.id } as SignatureTemplate));
          set({ signatureTemplates: templates });
        } catch (error) {
          console.error('Error fetching signatureTemplates:', error);
        }
      },

      addSignatureTemplate: async (tplData) => {
        const id = `sigtpl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const newTpl: SignatureTemplate = {
          ...tplData,
          id,
          creadoEn: new Date().toISOString(),
        };
        try {
          await setDoc(doc(db, 'signatureTemplates', id), newTpl);
          set((state) => ({ signatureTemplates: [newTpl, ...state.signatureTemplates] }));
          return id;
        } catch (error) {
          console.error('Error adding signatureTemplate:', error);
          throw error;
        }
      },

      updateSignatureTemplate: async (id, data) => {
        try {
          const docRef = doc(db, 'signatureTemplates', id);
          const updateData = { ...data, actualizadoEn: new Date().toISOString() };
          await updateDoc(docRef, updateData);
          set((state) => ({
            signatureTemplates: state.signatureTemplates.map(t =>
              t.id === id ? { ...t, ...updateData } : t
            )
          }));
        } catch (error) {
          console.error('Error updating signatureTemplate:', error);
          throw error;
        }
      },

      deleteSignatureTemplate: async (id) => {
        try {
          await deleteDoc(doc(db, 'signatureTemplates', id));
          set((state) => ({
            signatureTemplates: state.signatureTemplates.filter(t => t.id !== id)
          }));
        } catch (error) {
          console.error('Error deleting signatureTemplate:', error);
          throw error;
        }
      },

      // ── Document Templates (Plantillas Documentales) ──────────────────────
      fetchDocumentTemplates: async () => {
        try {
          const q = query(collection(db, 'document_templates'), orderBy('creadoEn', 'desc'));
          const snapshot = await getDocs(q);
          const templates: DocumentTemplate[] = [];
          snapshot.forEach(d => templates.push({ ...d.data(), id: d.id } as DocumentTemplate));
          set({ documentTemplates: templates });
        } catch (error) {
          console.error('Error fetching document_templates:', error);
        }
      },

      addDocumentTemplate: async (tplData) => {
        const id = `doctpl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const newTpl: DocumentTemplate = {
          ...tplData,
          id,
          creadoEn: new Date().toISOString(),
        };
        try {
          await setDoc(doc(db, 'document_templates', id), newTpl);
          set((state) => ({ documentTemplates: [newTpl, ...state.documentTemplates] }));
          return id;
        } catch (error) {
          console.error('Error adding document_template:', error);
          throw error;
        }
      },

      updateDocumentTemplate: async (id, data) => {
        try {
          const docRef = doc(db, 'document_templates', id);
          const updateData = { ...data, actualizadoEn: new Date().toISOString() };
          await updateDoc(docRef, updateData);
          set((state) => ({
            documentTemplates: state.documentTemplates.map(t =>
              t.id === id ? { ...t, ...updateData } : t
            )
          }));
        } catch (error) {
          console.error('Error updating document_template:', error);
          throw error;
        }
      },

      deleteDocumentTemplate: async (id) => {
        try {
          await deleteDoc(doc(db, 'document_templates', id));
          set((state) => ({
            documentTemplates: state.documentTemplates.filter(t => t.id !== id)
          }));
        } catch (error) {
          console.error('Error deleting document_template:', error);
          throw error;
        }
      },

    }),

    {
      name: 'ggss-storage-v2',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        employees: state.employees,
        sites: state.sites,
        currentUser: state.currentUser,
        f30History: state.f30History,
        contractHistory: state.contractHistory,
      }),
    }
  )
);
