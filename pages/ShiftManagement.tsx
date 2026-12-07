import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAppStore } from '../store/useAppStore';
import { normalizeText } from '../lib/textUtils';
import { db } from '../lib/firebase';
import { collection, query, where, onSnapshot, doc, updateDoc, Timestamp, getDocs, deleteDoc as firestoreDeleteDoc, setDoc } from 'firebase/firestore';
import {
    Calendar as CalendarIcon,
    MapPin,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    ChevronDown,
    Save,
    Edit3,
    CheckCircle2,
    XCircle,
    MoreHorizontal,
    Eraser,
    Users,
    Plus,
    UserMinus,
    GripVertical,
    Circle,
    AlertTriangle,
    AlertCircle,
    StickyNote,
    Clock
} from 'lucide-react';
import ManageStaffModal from '../components/ManageStaffModal';
import { useShiftManagementFacade } from '../lib/phase2/useShiftManagementFacade';

import { ContractStatusBadge } from '../components/phase3/ContractStatusBadge';
import { resolveEmployeeOperationalStatus } from '../lib/phase3/contratosService';
import { MonthContractSummary } from '../components/phase3/MonthContractSummary';
import { ContractBindingService } from '../lib/phase3/contractBindingService';
import { useContractShadowBatch } from '../lib/phase3/useContractShadowBatch';
import ShiftTransferModal from '../components/phase4/ShiftTransferModal';
import ShiftActionModal from '../components/phase4/ShiftActionModal';
import AdditionalShiftModal from '../components/phase4/AdditionalShiftModal';
import VacancyCoverageModal from '../components/phase4/VacancyCoverageModal';
import ShiftInfoModal from '../components/phase4/ShiftInfoModal';
import { ArrowRightLeft, LayoutGrid, CalendarDays } from 'lucide-react';

// --- Types ---

type ShiftStatus = 'programado' | 'asistio_manual' | 'asistio_manual_completed' | 'ausente' | 'noche' | 'descanso' | 'trasladado' | null;

interface ProgramacionDoc {
    id?: string;
    employeeId: string;
    siteId: string | number; // Support both
    date: string; // YYYY-MM-DD
    status: 'programado' | 'noche' | 'descanso' | 'trasladado';
}


interface AsistenciaDigitalDoc {
    id?: string;
    employeeId: string;
    siteId: string | number;
    timestamp: Timestamp;
    photoUrl?: string;
    gpsLocation?: { lat: number, lng: number };
    isValidated: boolean;
}

interface AsistenciaManualDoc {
    id?: string;
    employeeId: string;
    date: string; // YYYY-MM-DD
    status: 'presente' | 'ausente';
    editorId?: string;
    updatedAt?: Timestamp;
    siteId?: string | number;
}

// Helper to format date YYYY-MM-DD
const formatDateKey = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const ShiftManagement: React.FC = () => {
    const { sites, employees, currentUser, fetchInitialData, showConfirmation, contratos, fetchContratos } = useAppStore();

    // --- State ---
    const [includeFalabella, setIncludeFalabella] = useState(false);
    const [onlyFalabella, setOnlyFalabella] = useState(false);

    const filteredSitesForUser = useMemo(() => {
        let baseSites = sites;
        if (currentUser?.role === 'supervisor') {
            const currentEmp = employees.find(e => e.id === currentUser?.uid);
            baseSites = sites.filter(s => currentEmp?.assignedSites?.includes(s.id));
        }
        return baseSites.filter(s => {
            // No mostrar sucursales inactivas
            if (s.active === false) return false;

            const isFalabella = normalizeText(s.empresa || '').includes('falabella') || normalizeText(s.name || '').includes('falabella');
            
            if (onlyFalabella) {
                return isFalabella;
            }
            if (!includeFalabella) {
                return !isFalabella;
            }
            return true;
        });
    }, [sites, currentUser, employees, includeFalabella, onlyFalabella]);
    const [currentDate, setCurrentDate] = useState(new Date());
    const [selectedSiteId, setSelectedSiteId] = useState<string | number>('');
    const currentSelectedSite = useMemo(() => {
        return filteredSitesForUser.find(s => String(s.id) === String(selectedSiteId)) || sites.find(s => String(s.id) === String(selectedSiteId));
    }, [filteredSitesForUser, sites, selectedSiteId]);
    const [siteInputValue, setSiteInputValue] = useState('');
    const [showSiteList, setShowSiteList] = useState(false);
    const siteSearchRef = useRef<HTMLDivElement>(null);
    const [isEditMode, setIsEditMode] = useState(false);
    const [isManageStaffOpen, setIsManageStaffOpen] = useState(false);

    // Soporte responsivo móvil (vertical y horizontal): evita colapso de altura y habilita vista calendario táctil
    const [isMobileViewport, setIsMobileViewport] = useState(() => {
        if (typeof window === 'undefined') return false;
        const w = window.innerWidth;
        const h = window.innerHeight;
        return w < 768 || (h <= 540 && w > h);
    });
    const [mobileViewMode, setMobileViewMode] = useState<'cards' | 'grid'>(() => {
        if (typeof window === 'undefined') return 'grid';
        return window.innerWidth < 768 ? 'cards' : 'grid';
    });
    const hasManualMobileViewRef = useRef(false);
    const [collapsedEmpIds, setCollapsedEmpIds] = useState<Set<string>>(new Set());
    const lastPointerTypeRef = useRef<string>('mouse');

    useEffect(() => {
        const updateResponsiveLayout = () => {
            const w = window.innerWidth;
            const h = window.innerHeight;
            const isShortLandscape = h <= 540 && w > h;
            const compact = w < 768 || isShortLandscape;
            setIsMobileViewport(compact);
            if (!hasManualMobileViewRef.current) {
                setMobileViewMode(w < 768 ? 'cards' : 'grid');
            }
        };
        window.addEventListener('resize', updateResponsiveLayout);
        window.addEventListener('orientationchange', updateResponsiveLayout);
        return () => {
            window.removeEventListener('resize', updateResponsiveLayout);
            window.removeEventListener('orientationchange', updateResponsiveLayout);
        };
    }, []);

    // Orden manual del personal (borrador local hasta pulsar GUARDAR CAMBIOS)
    const [orderDraft, setOrderDraft] = useState<string[] | null>(null);
    const [rowDragId, setRowDragId] = useState<string | null>(null);
    const [rowDragOverId, setRowDragOverId] = useState<string | null>(null);

    // Click and Drag State
    const [isDragging, setIsDragging] = useState(false);
    const [dragEmployeeId, setDragEmployeeId] = useState<string | null>(null);
    const [activeTool, setActiveTool] = useState<'programado' | 'noche' | 'descanso' | 'asistio_manual' | 'ausente' | 'eraser' | 'nota'>('programado');

    // Data State
    const [programmingMap, setProgrammingMap] = useState<Record<string, ProgramacionDoc>>({});
    const [digitalAttendanceMap, setDigitalAttendanceMap] = useState<Record<string, AsistenciaDigitalDoc>>({});
    const [manualAttendanceMap, setManualAttendanceMap] = useState<Record<string, AsistenciaManualDoc>>({});
    const [notasMap, setNotasMap] = useState<Record<string, { id: string, nota: string, author: string }>>({});

    // Local Changes for Edit Mode (before save)
    const [pendingChanges, setPendingChanges] = useState<Record<string, ShiftStatus>>({});
    const [conflictError, setConflictError] = useState<string | null>(null);

    // Modal State
    const [noteModal, setNoteModal] = useState<{ isOpen: boolean, empId: string, day: Date, currentNote: string, id?: string, key: string } | null>(null);
    const [detailModal, setDetailModal] = useState<{
        isOpen: boolean;
        data: AsistenciaDigitalDoc | null;
        employeeName: string;
        nota?: { autor: string, texto: string };
    }>({ isOpen: false, data: null, employeeName: '' });

    const [manualEntryPrompt, setManualEntryPrompt] = useState<{
        empId: string;
        day: Date;
        key: string;
    } | null>(null);

    const [transferModal, setTransferModal] = useState<{
        isOpen: boolean;
        colaboradorId: string;
        colaboradorNombre: string;
        colaboradorRut: string;
        sucursalOrigenId: string | number;
        sucursalOrigenNombre: string;
        fecha: string;
    } | null>(null);

    const [actionModal, setActionModal] = useState<{
        isOpen: boolean;
        empId: string;
        fecha: string;
        shiftStatus: string;
        requiereCobertura: boolean;
        shiftId?: string;
        isConflict?: boolean;
    } | null>(null);

    const [additionalModal, setAdditionalModal] = useState<{
        isOpen: boolean;
        colaboradorId: string;
        colaboradorNombre: string;
        fecha: string;
    } | null>(null);

    const [coverageModal, setCoverageModal] = useState<{
        isOpen: boolean;
        vacanteTurnoId: string;
        sucursalId: string | number;
        fecha: string;
    } | null>(null);

    const [infoModal, setInfoModal] = useState<{
        isOpen: boolean;
        empId: string;
        fecha: string;
        shiftStatus: 'programado' | 'noche' | 'descanso' | 'trasladado';
        shiftDetails?: Record<string, any>;
        isConflict?: boolean;
        nota?: { autor: string, texto: string };
    } | null>(null);

    // Init default site
    useEffect(() => {
        if (filteredSitesForUser.length > 0 && !selectedSiteId) {
            setSelectedSiteId(filteredSitesForUser[0].id);
        }
    }, [filteredSitesForUser, selectedSiteId]);

    useEffect(() => {
        if (selectedSiteId) {
            const site = sites.find(s => String(s.id) === String(selectedSiteId));
            if (site) setSiteInputValue(site.name);
        }
    }, [selectedSiteId, sites]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent | PointerEvent) => {
            if (siteSearchRef.current && !siteSearchRef.current.contains(event.target as Node)) {
                setShowSiteList(false);
                if (selectedSiteId) {
                    const site = filteredSitesForUser.find(s => String(s.id) === String(selectedSiteId));
                    if (site) setSiteInputValue(site.name);
                }
            }
        };
        document.addEventListener('pointerdown', handleClickOutside);
        return () => document.removeEventListener('pointerdown', handleClickOutside);
    }, [selectedSiteId, filteredSitesForUser]);

    // --- Global Mouse Up Listener for Dragging ---
    useEffect(() => {
        const handleGlobalMouseUp = () => {
            setIsDragging(false);
            setDragEmployeeId(null);
        };
        window.addEventListener('mouseup', handleGlobalMouseUp);
        return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
    }, []);

    // --- Firebase Listeners ---
    // OPTIMIZACIÓN: Filtrar por rango de fechas del mes visible + sitio seleccionado
    // Antes: descargaba las 3 colecciones COMPLETAS sin filtro (fuga masiva)
    const firstDay = formatDateKey(new Date(currentDate.getFullYear(), currentDate.getMonth(), 1));
    const lastDay = formatDateKey(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0));

    useEffect(() => {
        if (!selectedSiteId) return;

        // 1. Listen to Programming — filtrado por mes visible
        const progQuery = query(
            collection(db, 'programacion'),
            where('date', '>=', firstDay),
            where('date', '<=', lastDay)
        );
        const unsubProg = onSnapshot(progQuery, (snapshot) => {
            const map: Record<string, ProgramacionDoc> = {};
            snapshot.docs.forEach(doc => {
                const data = doc.data() as ProgramacionDoc;
                const key = `${data.siteId}_${data.employeeId}_${data.date}`;
                map[key] = { ...data, id: doc.id };
            });
            setProgrammingMap(map);
        });

        // 2. Listen to Digital Attendance — filtrado por mes visible
        const digQuery = query(
            collection(db, 'asistencia_digital'),
            where('date', '>=', firstDay),
            where('date', '<=', lastDay)
        );
        const unsubDig = onSnapshot(digQuery, (snapshot) => {
            const map: Record<string, AsistenciaDigitalDoc> = {};
            snapshot.docs.forEach(doc => {
                const data = doc.data() as any;
                const dateStr = data.date || formatDateKey(data.timestamp.toDate());
                const key = `${data.siteId}_${data.employeeId}_${dateStr}`;
                map[key] = { ...data, id: doc.id };
            });
            setDigitalAttendanceMap(map);
        });

        // 3. Listen to Manual Attendance — filtrado por mes visible
        const manQuery = query(
            collection(db, 'asistencia_manual'),
            where('date', '>=', firstDay),
            where('date', '<=', lastDay)
        );
        const unsubMan = onSnapshot(manQuery, (snapshot) => {
            const map: Record<string, AsistenciaManualDoc> = {};
            snapshot.docs.forEach(doc => {
                const data = doc.data() as AsistenciaManualDoc;
                // Soporte para registros antiguos sin siteId, y nuevos con siteId
                const sitePart = data.siteId ? `${data.siteId}_` : '';
                const key = `${sitePart}${data.employeeId}_${data.date}`;
                map[key] = { ...data, id: doc.id };
            });
            setManualAttendanceMap(map);
        });

        // 4. Listen to Notas
        const notasQuery = query(
            collection(db, 'notas_turnos'),
            where('date', '>=', firstDay),
            where('date', '<=', lastDay)
        );
        const unsubNotas = onSnapshot(notasQuery, (snapshot) => {
            const map: Record<string, any> = {};
            snapshot.docs.forEach(doc => {
                const data = doc.data();
                const key = `${data.siteId}_${data.empId}_${data.date}`;
                map[key] = { ...data, id: doc.id };
            });
            setNotasMap(map);
        });

        return () => {
            unsubProg();
            unsubDig();
            unsubMan();
            unsubNotas();
        };
    }, [firstDay, lastDay, selectedSiteId]);

    // Refrescar todos los contratos al cambiar de mes para mantener consistencia con RRHH (sin truncar contratos nuevos)
    useEffect(() => {
        fetchContratos();
    }, [firstDay, fetchContratos]);

    // --- Helpers ---
    const getDaysInMonth = (date: Date) => {
        const year = date.getFullYear();
        const month = date.getMonth();
        const days = new Date(year, month + 1, 0).getDate();
        const daysArray = [];
        for (let i = 1; i <= days; i++) {
            daysArray.push(new Date(year, month, i));
        }
        return daysArray;
    };

    const days = getDaysInMonth(currentDate);

    const handlePrevMonth = () => {
        setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
    };
    const handleNextMonth = () => {
        setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
    };

    const getCellKey = (empId: string, day: Date) => {
        return `${selectedSiteId}_${empId}_${formatDateKey(day)}`;
    };

    const getCellStatus = (empId: string, day: Date): {
        type: 'empty' | 'programado' | 'noche' | 'descanso' | 'digital' | 'manual_present' | 'manual_absent' | 'trasladado',
        details?: any,
        completed?: boolean,
        programmedStatus?: 'programado' | 'noche' | 'descanso' | 'trasladado'
    } => {
        const dateKey = formatDateKey(day);
        const key = getCellKey(empId, day);
        
        let progStatus = programmingMap[key]?.status;
        if (programmingMap[key]) {
            const prog = programmingMap[key] as any;
            const turno = String(prog.turno || prog.codigoTurno || '').trim().toUpperCase();
            if (progStatus === 'noche' || turno === 'N' || turno === 'NOCHE') {
                progStatus = 'noche';
            }
        }

        if (pendingChanges[key] !== undefined) {
            if (pendingChanges[key] === 'programado') return { type: 'programado' };
            if (pendingChanges[key] === 'noche') return { type: 'noche' };
            if (pendingChanges[key] === 'descanso') return { type: 'descanso' };
            if (pendingChanges[key] === 'asistio_manual') return { type: 'manual_present', programmedStatus: progStatus };
            if (pendingChanges[key] === 'asistio_manual_completed') return { type: 'manual_present', completed: true, programmedStatus: progStatus };
            if (pendingChanges[key] === 'ausente') return { type: 'manual_absent' };
            if (pendingChanges[key] === null) return { type: 'empty' };
        }

        const manualKeyFull = `${selectedSiteId}_${empId}_${dateKey}`;
        const manualKeyFallback = `${empId}_${dateKey}`; // fallback: registros históricos sin siteId
        const manualDoc = manualAttendanceMap[manualKeyFull] ?? manualAttendanceMap[manualKeyFallback];
        const manualStatus = manualDoc?.status;

        if (manualStatus === 'presente') {
            return { type: 'manual_present', details: manualDoc, programmedStatus: progStatus };
        }
        if (manualStatus === 'ausente') return { type: 'manual_absent', details: manualDoc };

        if (digitalAttendanceMap[key]) {
            return { type: 'digital', details: digitalAttendanceMap[key], programmedStatus: progStatus };
        }

        if (programmingMap[key]) {
            const prog = programmingMap[key] as any;
            const status = prog.status;
            const turno = String(prog.turno || prog.codigoTurno || '').trim().toUpperCase();

            if (status === 'noche' || turno === 'N' || turno === 'NOCHE') return { type: 'noche', details: prog };
            if (status === 'descanso' || turno === 'D' || turno === 'DESCANSO') return { type: 'descanso', details: prog };
            if (status === 'trasladado') return { type: 'trasladado', details: prog };
            return { type: 'programado', details: prog };
        }

        return { type: 'empty' };
    };

    // --- Cell Interaction Handlers ---

    const handlePaintCell = useCallback((empId: string, day: Date) => {
        const key = getCellKey(empId, day);
        let nextStatus: ShiftStatus = 'programado';

        if (activeTool === 'noche') nextStatus = 'noche';
        else if (activeTool === 'descanso') nextStatus = 'descanso';
        else if (activeTool === 'asistio_manual') nextStatus = 'asistio_manual';
        else if (activeTool === 'ausente') nextStatus = 'ausente';
        else if (activeTool === 'eraser') nextStatus = null;
        else if (activeTool === 'nota') return;

        setPendingChanges(prev => ({
            ...prev,
            [key]: nextStatus
        }));
    }, [selectedSiteId, activeTool]);

    const applyEditCellAction = (empId: string, day: Date, currentStatus: string): boolean => {
        if (!isEditMode) return false;
        const key = getCellKey(empId, day);

        if (activeTool === 'nota') {
            const existingNota = notasMap[key];
            setNoteModal({
                isOpen: true,
                empId,
                day,
                currentNote: existingNota ? existingNota.nota : '',
                id: existingNota ? existingNota.id : undefined,
                key
            });
            return false;
        }

        // Initial Cycle / Toggle logic on click/tap
        let nextState: ShiftStatus = 'programado';

        if (activeTool === 'eraser') {
            nextState = null;
        } else {
            nextState = activeTool as ShiftStatus;

            // Si el estado actual ya coincide con la herramienta, borramos (toggle)
            if (currentStatus === 'programado' && activeTool === 'programado') nextState = null;
            else if (currentStatus === 'noche' && activeTool === 'noche') nextState = null;
            else if (currentStatus === 'descanso' && activeTool === 'descanso') nextState = null;
            else if (currentStatus === 'manual_present' && activeTool === 'asistio_manual') {
                nextState = null;
            }
            else if (currentStatus === 'manual_absent' && activeTool === 'ausente') nextState = null;

            // Add step for manual attendance
            if (activeTool === 'asistio_manual' && nextState !== null) {
                setManualEntryPrompt({ empId, day, key });
                return false;
            }
        }

        setPendingChanges(prev => ({
            ...prev,
            [key]: nextState
        }));
        return true;
    };

    const handleCellMouseDown = (empId: string, day: Date, currentStatus: string) => {
        if (!isEditMode) return;
        const startedPaint = applyEditCellAction(empId, day, currentStatus);
        if (startedPaint) {
            setIsDragging(true);
            setDragEmployeeId(empId);
        }
    };

    const handleCellMouseEnter = (empId: string, day: Date) => {
        if (isEditMode && isDragging && empId === dragEmployeeId) {
            handlePaintCell(empId, day);
        }
    };

    const handleCellClick = (empId: string, day: Date) => {
        if (!isEditMode) {
            const status = getCellStatus(empId, day);
            const key = getCellKey(empId, day);
            const notaForCell = notasMap[key];
            const notaData = notaForCell ? { autor: notaForCell.author || 'Usuario', texto: notaForCell.nota } : undefined;

            if (status.type === 'digital' && status.details) {
                const emp = employees.find(e => e.id === empId);
                setDetailModal({
                    isOpen: true,
                    data: status.details,
                    employeeName: emp ? `${emp.firstName} ${emp.lastNamePaterno}` : 'Desconocido',
                    nota: notaData
                });
            } else if (
                (status.type === 'programado' || status.type === 'noche' || status.type === 'descanso' || status.type === 'trasladado' || status.type === 'manual_present' || status.type === 'manual_absent' || status.type === 'empty') && 
                (status.details || notaData)
            ) {
                const emp = employees.find(e => e.id === empId);
                if (emp) {
                    let modalStatus: 'programado' | 'noche' | 'descanso' | 'trasladado' = 'programado';
                    if (['programado', 'noche', 'descanso', 'trasladado'].includes(status.type)) {
                        modalStatus = status.type as any;
                    } else if (status.type === 'manual_present' || status.type === 'manual_absent') {
                        modalStatus = (status.programmedStatus as any) === 'noche' ? 'noche' : 'programado';
                    }

                    // Siempre mostrar modal informativo (solo lectura)
                    setInfoModal({
                        isOpen: true,
                        empId: emp.id,
                        fecha: formatDateKey(day),
                        shiftStatus: modalStatus,
                        shiftDetails: status.details,
                        isConflict: conflictingCells.has(`${emp.id}_${formatDateKey(day)}`),
                        nota: notaData
                    });
                }
            }
        }
        // If isEditMode, MouseDown handled it
    };

    const { saveChanges: facadeSaveChanges, isSaving } = useShiftManagementFacade();

    const [summaryModalState, setSummaryModalState] = useState<{
        isOpen: boolean;
        result?: import('../lib/phase2/useShiftManagementFacade').SaveChangesResult;
        contractAlerts?: string[];
        conflictCheckPending?: boolean;
    }>({ isOpen: false });
    const [savedTokens, setSavedTokens] = useState<Record<string, string>>({});

    // ── ConflictWarnings: listener en tiempo real ─────────────────────────────
    const [conflictWarnings, setConflictWarnings] = useState<any[]>([]);
    const [dismissedWarnings, setDismissedWarnings] = useState<Set<string>>(new Set());

    useEffect(() => {
        const mesStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;

        const warningsQuery = query(
            collection(db, 'ConflictWarnings'),
            where('mes', '==', mesStr)
        );
        const unsub = onSnapshot(warningsQuery, (snap) => {
            const warnings: any[] = [];
            snap.docs.forEach(d => {
                const data = d.data();
                if (data.acknowledged !== true) {
                    warnings.push({ id: d.id, ...data });
                }
            });
            setConflictWarnings(warnings);
        });
        return () => unsub();
    }, [currentDate]);

    const dismissWarning = (id: string) => {
        setDismissedWarnings(prev => {
            const next = new Set(prev);
            next.add(id);
            return next;
        });
        const ref = doc(db, 'ConflictWarnings', id);
        updateDoc(ref, { acknowledged: true }).catch(console.error);
    };

    // Elimina una fecha específica del ConflictWarning de un colaborador.
    // Si no quedan conflictos en ese mes, marca el doc como acknowledged.
    const clearConflictForDate = async (empId: string, fecha: string) => {
        const warningDoc = conflictWarnings.find(w => w.colaboradorId === empId);
        if (!warningDoc) return;
        const remaining = (warningDoc.conflictos || []).filter((c: any) => c.fecha !== fecha);
        const ref = doc(db, 'ConflictWarnings', warningDoc.id);
        if (remaining.length === 0) {
            await updateDoc(ref, { acknowledged: true, conflictos: [], totalConflictos: 0 }).catch(console.error);
        } else {
            await updateDoc(ref, { conflictos: remaining, totalConflictos: remaining.length }).catch(console.error);
        }
    };

    const saveChanges = async (overrideConflicts: boolean = false) => {
        // El orden del personal es independiente de los turnos: se guarda primero y no altera la programación
        await persistStaffOrder();
        setConflictError(null);

        // Mostrar alerta visual si el contrato no alcanza a cubrir turnos asignados, sin impedir la programación
        let currentContractAlerts: string[] = [];
        if (featureFlag?.mode === 'canary' && featureFlag?.enabled && !overrideConflicts) {
            Object.keys(pendingChanges).forEach(key => {
                const parts = key.split('_');
                const empId = parts.slice(1, -1).join('_');
                const dateKey = parts[parts.length - 1];
                const newStatus = pendingChanges[key];
                if (newStatus && ['programado', 'noche', 'digital', 'descanso'].includes(newStatus)) {
                    const evalResult = employeeContractEvaluations[empId]?.[dateKey];
                    if (evalResult && evalResult.estado !== 'compatible') {
                        const emp = employees.find(e => e.id === empId);
                        const empName = emp ? `${emp.firstName} ${emp.lastNamePaterno}` : empId;
                        let reason = 'Sin contrato que cubra esta fecha';
                        if (evalResult.estado === 'otra_sucursal') reason = 'Contrato vigente pertenece a otra sucursal';
                        else if (evalResult.estado === 'multiples') reason = 'Existen múltiples contratos vigentes';
                        currentContractAlerts.push(`${empName} el día ${dateKey}: ${reason}`);
                    }
                }
            });
        }

        // La vigencia contractual es informativa (badge "Renovar contrato") y NUNCA bloquea la programación de turnos.
        const result = await facadeSaveChanges({
            pendingChanges,
            programmingMap,
            sites,
            employees,
            currentUser,
            previousTokens: savedTokens,
            overrideConflicts,
        });

        setSavedTokens(result.newTokens);

        // Limpiar de pendingChanges aquellos que fueron exitosos
        const newPending = { ...pendingChanges };
        const failedIds = result.failedColabIds;
        Object.keys(newPending).forEach(key => {
            const empId = key.split('_').slice(1, -1).join('_');
            if (!failedIds.includes(empId)) {
                delete newPending[key];
            }
        });
        setPendingChanges(newPending);

        if (result.technicalErrors.length > 0 || (result.conflicts && result.conflicts.length > 0)) {
            // Solo errores técnicos o conflictos bloquean con modal
            setSummaryModalState({ isOpen: true, result, contractAlerts: [], conflictCheckPending: result.conflictCheckPending });
        } else {
            // Guardado exitoso: limpiar conflictos de celdas borradas
            const cleanupPromises: Promise<void>[] = [];
            Object.entries(pendingChanges).forEach(([key, status]) => {
                if (status === null) {
                    // key = {siteId}_{empId}_{fecha}
                    const parts = key.split('_');
                    const fecha = parts[parts.length - 1];
                    const empId = parts.slice(1, -1).join('_');
                    // Si esa celda tenía un conflicto activo, limpiar el warning
                    if (conflictingCells.has(`${empId}_${fecha}`)) {
                        cleanupPromises.push(clearConflictForDate(empId, fecha));
                    }
                }
            });
            if (cleanupPromises.length > 0) {
                await Promise.allSettled(cleanupPromises);
            }
            // Salir de modo edición
            setIsEditMode(false);
            setConflictError(null);
            setSavedTokens({});
        }
    };

    const handleSaveNote = async () => {
        if (!noteModal) return;
        try {
            const docId = noteModal.id || noteModal.key;
            const ref = doc(db, 'notas_turnos', docId);
            
            const emp = employees.find(e => e.id === noteModal.empId);
            const currentUserObj = employees.find(e => e.id === currentUser?.uid);
            const author = currentUserObj ? `${currentUserObj.firstName} ${currentUserObj.lastNamePaterno}` : 'Admin';
            
            await setDoc(ref, {
                siteId: selectedSiteId,
                empId: noteModal.empId,
                date: formatDateKey(noteModal.day),
                nota: noteModal.currentNote,
                author,
                createdAt: Timestamp.now()
            });
            setNoteModal(null);
        } catch (e) {
            console.error("Error saving note:", e);
        }
    };

    const handleDeleteNote = async () => {
        if (!noteModal || !noteModal.id) {
            setNoteModal(null);
            return;
        }
        try {
            await firestoreDeleteDoc(doc(db, 'notas_turnos', noteModal.id));
            setNoteModal(null);
        } catch (e) {
            console.error("Error deleting note:", e);
        }
    };

    const handleForceConflicts = async () => {
        setSummaryModalState({ isOpen: false });
        try {
            const result = await facadeSaveChanges({
                pendingChanges,
                programmingMap,
                sites,
                employees,
                currentUser,
                previousTokens: {},  // Forzar nuevos tokens para evitar idempotencia
                overrideConflicts: true,
            });
            // Limpiar todos los pending tras guardar forzado
            setPendingChanges({});
            setSavedTokens({});
            setIsEditMode(false);
            setConflictError(null);
            if (result.technicalErrors.length > 0) {
                setSummaryModalState({ isOpen: true, result, contractAlerts: [], conflictCheckPending: false });
            }
        } catch (e) {
            console.error("Error al forzar guardado:", e);
        }
    };

    const handleRetryTechnical = async () => {
        if (!summaryModalState.result) return;
        const failedIds = summaryModalState.result.failedColabIds;
        
        // Filtramos pendingChanges para dejar solo los de los trabajadores que fallaron técnicamente
        // (y que no están en conflictos, porque los conflictos no se reintentan así)
        // En realidad, failedColabIds incluye conflictos y technical errors. 
        // Mejor limpiamos los conflictos de pendingChanges y dejamos que el usuario decida.
        // Por ahora cerramos el modal e invocamos saveChanges de nuevo.
        setSummaryModalState({ isOpen: false });
        await saveChanges();
    };

    const discardChanges = () => {
        setOrderDraft(null);
        setPendingChanges({});
        setIsEditMode(false);
        setSavedTokens({});
    };

    const handleUpdateStaff = async (selectedIds: string[]) => {
        try {
            const batchPromises = [];
            const currentSiteEmployees = employees.filter(e => e.currentSiteId == selectedSiteId);

            for (const emp of currentSiteEmployees) {
                if (!selectedIds.includes(emp.id)) {
                    const ref = doc(db, 'Colaboradores', emp.id);
                    batchPromises.push(updateDoc(ref, { currentSiteId: 0 }));
                }
            }

            for (const id of selectedIds) {
                const emp = employees.find(e => e.id === id);
                if (emp && emp.currentSiteId != selectedSiteId) {
                    const ref = doc(db, 'Colaboradores', id);
                    batchPromises.push(updateDoc(ref, { currentSiteId: Number(selectedSiteId) }));
                }
            }

            await Promise.all(batchPromises);
            await fetchInitialData(true);

        } catch (e) {
            console.error("Error updating staff:", e);
        }
    };

    const handleRemoveEmployeeFromSite = (empId: string) => {
        showConfirmation({
            title: "Quitar Colaborador",
            message: "¿Seguro que deseas quitar a este colaborador de esta sucursal?",
            onConfirm: async () => {
                try {
                    const ref = doc(db, 'Colaboradores', empId);
                    await updateDoc(ref, { currentSiteId: 0 });
                    await fetchInitialData(true);
                } catch (e) {
                    console.error("Error removing employee:", e);
                }
            }
        });
    };

    // --- FILTERED LIST FOR DISPLAY ---
    // Sucursal del último contrato (no anulado) de cada colaborador: respaldo para quienes no tienen sucursal en su perfil
    const latestContractSiteByEmployee = useMemo(() => {
        const latest = new Map<string, { inicio: string; sucursalId: string }>();
        (contratos || []).forEach(c => {
            if (c.estado === 'anulado' || !c.sucursalId || String(c.sucursalId) === '0') return;
            const prev = latest.get(c.colaboradorId);
            const inicio = c.fechaInicio || '';
            if (!prev || inicio > prev.inicio) latest.set(c.colaboradorId, { inicio, sucursalId: String(c.sucursalId) });
        });
        const result = new Map<string, string>();
        latest.forEach((v, k) => result.set(k, v.sucursalId));
        return result;
    }, [contratos]);

    const extraEmployeeIds = new Set<string>();
    Object.values(programmingMap).forEach(doc => {
        if (doc.siteId == selectedSiteId) {
            extraEmployeeIds.add(doc.employeeId);
        }
    });

    const baseVisibleEmployees = employees.filter(emp => {
        // Con programación en el mes visible: siempre se muestra (no se pierde información existente)
        if (extraEmployeeIds.has(emp.id)) return true;
        // Colaboradores inactivos no se listan en la gestión de turnos
        if (resolveEmployeeOperationalStatus(emp) === 'inactivo') return false;
        // Asignación explícita desde el perfil del empleado: NO depende de la vigencia del contrato
        if (emp.currentSiteId == selectedSiteId) return true;
        // Respaldo: sin sucursal en el perfil → usar la sucursal de su último contrato registrado
        const hasProfileSite = emp.currentSiteId && Number(emp.currentSiteId) > 0;
        return !hasProfileSite && String(latestContractSiteByEmployee.get(emp.id) ?? '') === String(selectedSiteId);
    });

    // Orden efectivo: borrador (modo edición) > orden guardado en la sucursal > orden base.
    // Los colaboradores sin posición guardada (nuevos) quedan al final conservando su orden original.
    // El orden es solo visual: los turnos se indexan por siteId_employeeId_fecha, por lo que
    // reordenar filas nunca altera programación, asistencia ni notas.
    const effectiveOrder: string[] | null = orderDraft ?? currentSelectedSite?.ordenPersonal ?? null;
    const finalVisibleEmployees = useMemo(() => {
        if (!effectiveOrder || effectiveOrder.length === 0) return baseVisibleEmployees;
        const position = new Map<string, number>();
        effectiveOrder.forEach((id, idx) => position.set(id, idx));
        return baseVisibleEmployees
            .map((emp, originalIdx) => ({ emp, originalIdx }))
            .sort((a, b) => {
                const pa = position.has(a.emp.id) ? position.get(a.emp.id)! : Number.MAX_SAFE_INTEGER;
                const pb = position.has(b.emp.id) ? position.get(b.emp.id)! : Number.MAX_SAFE_INTEGER;
                return pa !== pb ? pa - pb : a.originalIdx - b.originalIdx;
            })
            .map(x => x.emp);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [employees, selectedSiteId, programmingMap, effectiveOrder]);

    const moveEmployeeInOrder = (fromId: string, toId: string) => {
        if (fromId === toId) return;
        const ids = finalVisibleEmployees.map(e => e.id);
        const fromIdx = ids.indexOf(fromId);
        const toIdx = ids.indexOf(toId);
        if (fromIdx < 0 || toIdx < 0) return;
        ids.splice(fromIdx, 1);
        ids.splice(toIdx, 0, fromId);
        setOrderDraft(ids);
    };

    const shiftEmployeeOrder = (empId: string, delta: -1 | 1) => {
        const ids = finalVisibleEmployees.map(e => e.id);
        const idx = ids.indexOf(empId);
        const target = idx + delta;
        if (idx < 0 || target < 0 || target >= ids.length) return;
        [ids[idx], ids[target]] = [ids[target], ids[idx]];
        setOrderDraft(ids);
    };

    // Persiste el nuevo orden en Sucursales/{id}.ordenPersonal (campo opcional, retrocompatible)
    const persistStaffOrder = async (): Promise<boolean> => {
        if (!orderDraft || !selectedSiteId) return true;
        try {
            await updateDoc(doc(db, 'Sucursales', String(selectedSiteId)), { ordenPersonal: orderDraft });
            useAppStore.setState(state => ({
                sites: state.sites.map(s => String(s.id) === String(selectedSiteId) ? { ...s, ordenPersonal: orderDraft } : s)
            }));
            setOrderDraft(null);
            return true;
        } catch (e) {
            console.error('Error guardando orden del personal:', e);
            useAppStore.getState().showNotification('No se pudo guardar el nuevo orden del personal. Verifique sus permisos e intente nuevamente.', 'error');
            return false;
        }
    };

    // El borrador de orden pertenece a una sucursal: se descarta al cambiar de sucursal
    useEffect(() => {
        setOrderDraft(null);
    }, [selectedSiteId]);

    const shadowEmployeeIds = useMemo(() => finalVisibleEmployees.map(e => e.id), [finalVisibleEmployees]);
    
    const activeConflictWarnings = useMemo(() => {
        return conflictWarnings.filter(w => {
            if (dismissedWarnings.has(w.id)) return false;
            return shadowEmployeeIds.includes(w.colaboradorId);
        });
    }, [conflictWarnings, dismissedWarnings, shadowEmployeeIds]);

    const conflictingCells = useMemo(() => {
        const cells = new Set<string>();
        activeConflictWarnings.forEach(w => {
            w.conflictos.forEach((c: any) => {
                cells.add(`${w.colaboradorId}_${c.fecha}`);
            });
        });
        return cells;
    }, [activeConflictWarnings]);

    const { featureFlag } = useContractShadowBatch({
        employeeIds: shadowEmployeeIds,
        selectedSiteId,
        firstDay,
        lastDay,
        contratos,
        programmingMap
    });

    // --- PHASE 3: EVALUACION CONTRACTUAL MENSUAL OPTIMIZADA ---
    // 1. Precalcular el estado contractual de cada empleado para cada día del mes (independiente de si tiene turno o no)
    const employeeContractEvaluations = useMemo(() => {
        const evals: Record<string, Record<string, { estado: string, contratoId?: string }>> = {};
        finalVisibleEmployees.forEach(emp => {
            const empContracts = contratos.filter(c => c.colaboradorId === emp.id);
            evals[emp.id] = {};
            days.forEach(day => {
                const dateKey = formatDateKey(day);
                evals[emp.id][dateKey] = ContractBindingService.evaluateTurno(
                    emp.id,
                    String(selectedSiteId),
                    dateKey,
                    empContracts
                );
            });
        });
        return evals;
    }, [finalVisibleEmployees, days, contratos, selectedSiteId]);

    // 2. Calcular resumen mensual usando los turnos actuales y la evaluación precalculada
    const monthSummary = useMemo(() => {
        const summary = { totalTurnos: 0, sinContrato: 0, otraSucursal: 0, multiples: 0 };

        finalVisibleEmployees.forEach(emp => {
            const evals = employeeContractEvaluations[emp.id];
            days.forEach(day => {
                const status = getCellStatus(emp.id, day);
                if (status.type === 'programado' || status.type === 'noche' || status.type === 'digital' || status.type === 'manual_present') {
                    summary.totalTurnos++;
                    const evalRes = evals[formatDateKey(day)];
                    if (evalRes?.estado === 'sin_contrato') summary.sinContrato++;
                    else if (evalRes?.estado === 'otra_sucursal') summary.otraSucursal++;
                    else if (evalRes?.estado === 'multiples') summary.multiples++;
                }
            });
        });
        return summary;
    }, [finalVisibleEmployees, days, getCellStatus, employeeContractEvaluations]);

    // 3. Obtener el contrato activo de un empleado para la sucursal en el mes visible (para mostrar detalle en el badge)
    const getEmployeeActiveContrato = useCallback((empId: string) => {
        const empContracts = contratos.filter(c => c.colaboradorId === empId);
        if (empContracts.length === 0) return undefined;
        
        // Buscar contratos aplicables dentro de los días del mes visible
        const validContracts = empContracts.filter(c => {
            return days.some(day => {
                const dateKey = formatDateKey(day);
                return (c.estado === 'vigente' || c.estado === 'pendiente_firma') &&
                       dateKey >= c.fechaInicio &&
                       (!c.fechaTermino || dateKey <= c.fechaTermino) &&
                       c.sucursalId.toString() === selectedSiteId.toString();
            });
        });

        if (validContracts.length === 0) return undefined;
        // Retornar el contrato que tenga la fecha de término más lejana (el "último")
        return validContracts.sort((a, b) => {
            if (!a.fechaTermino) return -1; // indefinido gana
            if (!b.fechaTermino) return 1;
            return b.fechaTermino.localeCompare(a.fechaTermino); // más futuro primero
        })[0];
    }, [contratos, selectedSiteId, days]);

    // 3b. Contrato vencido más reciente (solo si NO hay contrato aplicable en el mes visible): señal de "Renovar contrato".
    //     No limita la programación de turnos; es solo un aviso visual.
    const getEmployeeExpiredContrato = useCallback((empId: string) => {
        if (getEmployeeActiveContrato(empId)) return undefined;
        const firstVisibleDay = days.length > 0 ? formatDateKey(days[0]) : '';
        const expired = contratos
            .filter(c =>
                c.colaboradorId === empId &&
                (c.estado === 'vigente' || c.estado === 'vencido') &&
                !!c.fechaTermino &&
                c.fechaTermino < firstVisibleDay
            )
            .sort((a, b) => (b.fechaTermino || '').localeCompare(a.fechaTermino || ''));
        return expired[0];
    }, [contratos, days, getEmployeeActiveContrato]);

    // 4. Obtener el peor estado contractual de un empleado en el mes visible
    const getEmployeeWorstContractState = useCallback((empId: string) => {
        const evals = employeeContractEvaluations[empId];
        if (!evals) return 'sin_contrato';
        
        let lastShiftDate = '';
        let hasOtraSucursal = false;

        // Determinar el último día con turno y si hay conflictos con otras sucursales
        for (const day of days) {
            const status = getCellStatus(empId, day);
            if (status.type === 'programado' || status.type === 'noche' || status.type === 'digital' || status.type === 'manual_present') {
                lastShiftDate = formatDateKey(day);
                const evalRes = evals[lastShiftDate];
                if (evalRes?.estado === 'otra_sucursal') hasOtraSucursal = true;
            }
        }

        const ultimoContrato = getEmployeeActiveContrato(empId);

        if (!lastShiftDate) {
            if (ultimoContrato) return 'compatible';
            if (hasOtraSucursal) return 'otra_sucursal';
            return 'sin_contrato';
        }
        
        // Regla simplificada de RRHH: Si el último contrato del mes tiene una fecha de término
        // mayor o igual a la del último turno trabajado, entonces está "Al día" (compatible)
        if (ultimoContrato) {
            if (!ultimoContrato.fechaTermino || ultimoContrato.fechaTermino >= lastShiftDate) {
                return 'compatible';
            } else {
                return 'sin_contrato';
            }
        }

        if (hasOtraSucursal) return 'otra_sucursal';
        return 'sin_contrato';
    }, [employeeContractEvaluations, days, getCellStatus, getEmployeeActiveContrato]);

    const handlePrevSite = () => {
        if (!selectedSiteId || filteredSitesForUser.length === 0) return;
        const currentIndex = filteredSitesForUser.findIndex(s => s.id === selectedSiteId);
        if (currentIndex > 0) {
            setSelectedSiteId(filteredSitesForUser[currentIndex - 1].id);
        } else {
            setSelectedSiteId(filteredSitesForUser[filteredSitesForUser.length - 1].id);
        }
    };

    const handleNextSite = () => {
        if (!selectedSiteId || filteredSitesForUser.length === 0) return;
        const currentIndex = filteredSitesForUser.findIndex(s => s.id === selectedSiteId);
        if (currentIndex < filteredSitesForUser.length - 1) {
            setSelectedSiteId(filteredSitesForUser[currentIndex + 1].id);
        } else {
            setSelectedSiteId(filteredSitesForUser[0].id);
        }
    };

    const TOOL_LABELS: Record<typeof activeTool, string> = {
        programado: 'Turno Día (X)',
        noche: 'Turno Noche (N)',
        descanso: 'Descanso (D)',
        asistio_manual: 'Asistió Manual (✓)',
        ausente: 'Ausente (A)',
        eraser: 'Borrar Casilla',
        nota: 'Añadir / Ver Nota'
    };

    const WEEKDAYS_MON_FIRST = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const firstWeekdayOffset = days.length > 0 ? (days[0].getDay() + 6) % 7 : 0;
    const pendingCount = Object.keys(pendingChanges).length + (orderDraft ? 1 : 0);

    const toggleEmpCardCollapse = (empId: string) => {
        setCollapsedEmpIds(prev => {
            const next = new Set(prev);
            if (next.has(empId)) next.delete(empId);
            else next.add(empId);
            return next;
        });
    };

    return (
        <div className={`max-w-[100vw] overflow-x-clip flex flex-col bg-slate-50 select-none ${isMobileViewport ? 'p-2.5 sm:p-4 min-h-full space-y-3 pb-8' : 'p-6 h-full space-y-6'}`}>
            
            {isSaving && (
                <div className="fixed inset-0 bg-slate-900/20 backdrop-blur-sm z-[100] flex items-center justify-center pointer-events-none">
                    <div className="bg-white p-6 rounded-2xl shadow-2xl border border-slate-100 flex flex-col items-center max-w-xs text-center pointer-events-auto">
                        <div className="w-12 h-12 border-4 border-slate-100 border-t-blue-600 rounded-full animate-spin mb-4"></div>
                        <h3 className="text-lg font-black text-slate-800 mb-1">Guardando...</h3>
                        <p className="text-sm font-medium text-slate-500">Procesando y validando los turnos. Esto puede tardar unos segundos.</p>
                    </div>
                </div>
            )}

            {/* Header & Controls */}
            {!isMobileViewport ? (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-xl shadow-sm border border-slate-200 shrink-0">
                <div className="flex items-start gap-4">
                    <div>
                        <h1 className="text-2xl font-black text-slate-900 flex items-center gap-2">
                            <CalendarIcon className="text-yellow-400" />
                            GESTIÓN DE TURNOS
                        </h1>
                        <div className="flex items-center gap-3 mt-1 flex-wrap">
                            <p className="text-slate-500 text-sm font-medium">
                                {currentSelectedSite?.name || 'Cargando sucursal...'}
                            </p>
                            {currentSelectedSite && (
                                <div 
                                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200/80 shadow-xs"
                                    title="Horario de funcionamiento configurable de esta sucursal (referencia para planificación de turnos)"
                                >
                                    <Clock size={12} className="text-blue-500 shrink-0" />
                                    <span>
                                        Horario: <strong className="font-bold">{currentSelectedSite.horario?.inicio || '07:30'}</strong> a <strong className="font-bold">{currentSelectedSite.horario?.termino || '19:30'}</strong>
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Conflictos (Área solicitada por usuario) */}
                    {activeConflictWarnings.length > 0 && (
                        <div className="bg-red-50 text-red-700 px-3 py-2 rounded-lg border border-red-200 text-sm font-bold flex flex-col gap-1 shadow-sm max-w-xs">
                            <div className="flex items-center gap-2">
                                <AlertTriangle size={16} className="text-red-500 animate-pulse" />
                                <span>{activeConflictWarnings.reduce((acc, w) => acc + w.totalConflictos, 0)} Conflictos de turno</span>
                            </div>
                            <button 
                                onClick={() => setSummaryModalState({ 
                                    isOpen: true, 
                                    result: { 
                                        success: 0, 
                                        conflicts: activeConflictWarnings.flatMap(w => {
                                            const emp = employees.find(e => e.id === w.colaboradorId);
                                            const name = emp ? `${emp.firstName} ${emp.lastNamePaterno}` : 'Colaborador';
                                            return w.conflictos.map((c: any) => `Conflicto: ${name} en: ${c.sucursalNombreA} y ${c.sucursalNombreB} (${c.fecha})`);
                                        }), 
                                        technicalErrors: [], 
                                        newTokens: {}, 
                                        failedColabIds: [], 
                                        conflictCheckPending: false 
                                    } 
                                })}
                                className="text-xs text-red-600 underline hover:text-red-800 text-left"
                            >
                                Ver detalles
                            </button>
                        </div>
                    )}
                </div>

                <div className="flex items-center gap-4 flex-wrap">
                    {/* Save / Edit Controls */}
                    {isEditMode ? (
                        <>
                        <div className="flex items-center gap-2">
                            <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 mr-2">
                                <button
                                    onClick={() => setActiveTool('programado')}
                                    className={`px-3 py-2 rounded-lg text-xs font-black transition-all ${activeTool === 'programado' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-200'}`}
                                    title="Turno Normal (X)"
                                >
                                    X
                                </button>
                                <button
                                    onClick={() => setActiveTool('noche')}
                                    className={`px-3 py-2 rounded-lg text-xs font-black transition-all ${activeTool === 'noche' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-200'}`}
                                    title="Turno Noche (N)"
                                >
                                    N
                                </button>
                                <button
                                    onClick={() => setActiveTool('descanso')}
                                    className={`px-3 py-2 rounded-lg text-xs font-black transition-all ${activeTool === 'descanso' ? 'bg-emerald-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-200'}`}
                                    title="Descanso (D)"
                                >
                                    D
                                </button>
                                <div className="w-px h-6 bg-slate-300 mx-1 self-center"></div>
                                <button
                                    onClick={() => setActiveTool('asistio_manual')}
                                    className={`px-3 py-2 rounded-lg text-xs font-black transition-all ${activeTool === 'asistio_manual' ? 'bg-green-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-200'}`}
                                    title="Asistencia Manual (✓)"
                                >
                                    ✓
                                </button>
                                <button
                                    onClick={() => setActiveTool('ausente')}
                                    className={`px-3 py-2 rounded-lg text-xs font-black transition-all ${activeTool === 'ausente' ? 'bg-rose-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-200'}`}
                                    title="Ausente (A)"
                                >
                                    A
                                </button>
                                <button
                                    onClick={() => setActiveTool('eraser')}
                                    className={`px-3 py-2 rounded-lg text-xs font-black transition-all ${activeTool === 'eraser' ? 'bg-red-500 text-white shadow-md' : 'text-slate-500 hover:bg-slate-200'}`}
                                    title="Borrar (Erase)"
                                >
                                    <Eraser size={16} />
                                </button>
                                <button
                                    onClick={() => setActiveTool('nota')}
                                    className={`px-3 py-2 rounded-lg text-xs font-black transition-all ml-1 ${activeTool === 'nota' ? 'bg-amber-500 text-white shadow-md' : 'text-amber-600 hover:bg-amber-100'}`}
                                    title="Añadir Nota"
                                >
                                    <StickyNote size={16} />
                                </button>
                            </div>

                            <button
                                onClick={discardChanges}
                                className="flex items-center gap-2 px-4 py-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg font-bold transition"
                            >
                                <XCircle size={18} /> Cancelar
                            </button>
                            <button
                                onClick={() => saveChanges(false)}
                                disabled={isSaving}
                                className={`flex items-center gap-2 px-6 py-2 rounded-lg font-bold transition ${isSaving ? 'bg-slate-300 text-slate-500 cursor-not-allowed' : 'bg-green-500 hover:bg-green-600 text-white shadow-lg shadow-green-200 animate-pulse-once'}`}
                            >
                                {isSaving ? (
                                    <>
                                        <div className="w-4 h-4 border-2 border-slate-500 border-t-transparent rounded-full animate-spin"></div>
                                        GUARDANDO...
                                    </>
                                ) : (
                                    <>
                                        <Save size={18} /> GUARDAR CAMBIOS
                                    </>
                                )}
                            </button>
                        </div>
                        {conflictError && (
                            <div className="mt-2 px-4 py-3 bg-red-50 border border-red-300 text-red-700 rounded-lg text-sm font-medium flex items-start gap-2">
                                <XCircle size={16} className="mt-0.5 shrink-0 text-red-500" />
                                <span>{conflictError}</span>
                            </div>
                        )}
                        </>
                    ) : (
                        <button
                            onClick={() => setIsEditMode(true)}
                            className="flex items-center gap-2 px-6 py-2 bg-yellow-400 hover:bg-yellow-500 text-yellow-900 rounded-lg shadow-lg shadow-yellow-100 font-bold transition"
                        >
                            <Edit3 size={18} /> PROGRAMAR / EDITAR
                        </button>
                    )}

                    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                        <button
                            onClick={handlePrevSite}
                            className="p-1 hover:bg-white hover:text-blue-600 rounded text-slate-600 transition shadow-sm"
                            title="Sucursal Anterior"
                        >
                            <ChevronUp size={18} />
                        </button>
                        <button
                            onClick={handleNextSite}
                            className="p-1 hover:bg-white hover:text-blue-600 rounded text-slate-600 transition shadow-sm"
                            title="Sucursal Siguiente"
                        >
                            <ChevronDown size={18} />
                        </button>
                    </div>

                    <div className="h-10 w-px bg-slate-200 mx-2 hidden md:block"></div>

                    <div className="flex flex-col gap-2">
                        <div className="relative flex items-center" ref={siteSearchRef}>
                            <MapPin className="absolute left-3 text-slate-400 w-4 h-4 z-10" />
                            <input
                                type="text"
                                className="pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-sm w-64 focus:ring-2 focus:ring-blue-500 outline-none bg-white text-slate-800 font-medium cursor-pointer"
                                placeholder="Buscar sucursal..."
                                value={siteInputValue}
                                onFocus={() => {
                                    setSiteInputValue('');
                                    setShowSiteList(true);
                                }}
                                onChange={(e) => {
                                    setSiteInputValue(e.target.value);
                                    setShowSiteList(true);
                                    const selectedSite = filteredSitesForUser.find(s => s.name === e.target.value);
                                    if (selectedSite) {
                                        setSelectedSiteId(selectedSite.id);
                                    }
                                }}
                            />
                            {showSiteList && (
                                <div className="absolute top-full left-0 w-full mt-1 bg-white border border-slate-200 rounded-lg shadow-2xl max-h-[70vh] overflow-y-auto z-[120]">
                                    {filteredSitesForUser
                                        .filter(s => normalizeText(s.name).includes(normalizeText(siteInputValue)))
                                        .map(site => (
                                        <div
                                            key={site.id}
                                            className="px-4 py-2 hover:bg-blue-50 cursor-pointer border-b border-slate-50 last:border-0"
                                            onClick={() => {
                                                setSelectedSiteId(site.id);
                                                setSiteInputValue(site.name);
                                                setShowSiteList(false);
                                            }}
                                        >
                                            <div className="text-sm font-bold text-slate-700">{site.name}</div>
                                            <div className="text-[10px] text-slate-400">{site.address}</div>
                                        </div>
                                    ))}
                                    {filteredSitesForUser.filter(s => normalizeText(s.name).includes(normalizeText(siteInputValue))).length === 0 && (
                                        <div className="p-4 text-xs text-slate-400 italic text-center">
                                            No hay sucursales que coincidan
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="flex items-center gap-3 px-1 text-xs text-slate-600 font-medium">
                            <label className="flex items-center gap-1.5 cursor-pointer hover:text-blue-600 transition-colors">
                                <input 
                                    type="checkbox" 
                                    className="rounded text-blue-600 focus:ring-blue-500"
                                    checked={includeFalabella}
                                    onChange={(e) => {
                                        setIncludeFalabella(e.target.checked);
                                        if (!e.target.checked) setOnlyFalabella(false);
                                    }}
                                />
                                Incluir Falabella
                            </label>
                            <label className="flex items-center gap-1.5 cursor-pointer hover:text-blue-600 transition-colors">
                                <input 
                                    type="checkbox" 
                                    className="rounded text-blue-600 focus:ring-blue-500"
                                    checked={onlyFalabella}
                                    onChange={(e) => {
                                        setOnlyFalabella(e.target.checked);
                                        if (e.target.checked) setIncludeFalabella(true);
                                    }}
                                />
                                Solo Falabella
                            </label>
                        </div>
                    </div>

                    <div className="flex items-center bg-white border border-slate-200 rounded-lg p-1">
                        <button onClick={handlePrevMonth} className="p-1 hover:bg-slate-100 rounded text-slate-500">
                            <ChevronLeft size={20} />
                        </button>
                        <span className="px-4 text-sm font-bold text-slate-800 w-32 text-center uppercase">
                            {currentDate.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' })}
                        </span>
                        <button onClick={handleNextMonth} className="p-1 hover:bg-slate-100 rounded text-slate-500">
                            <ChevronRight size={20} />
                        </button>
                    </div>
                </div>
            </div>
            ) : (
            <div className="bg-white p-3 sm:p-4 rounded-xl shadow-sm border border-slate-200 space-y-3 shrink-0">
                {/* Título + Toggle de vista móvil */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                        <h1 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2 leading-tight">
                            <CalendarIcon size={18} className="text-yellow-400 shrink-0" />
                            <span>GESTIÓN DE TURNOS</span>
                        </h1>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                            <p className="text-slate-600 text-xs sm:text-sm font-semibold truncate max-w-full">
                                {currentSelectedSite?.name || 'Cargando sucursal...'}
                            </p>
                            {currentSelectedSite && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80">
                                    <Clock size={11} className="text-blue-500 shrink-0" />
                                    {currentSelectedSite.horario?.inicio || '07:30'}–{currentSelectedSite.horario?.termino || '19:30'}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Toggle Calendario / Grilla */}
                    <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0" role="group" aria-label="Modo de visualización">
                        <button
                            type="button"
                            onClick={() => {
                                hasManualMobileViewRef.current = true;
                                setMobileViewMode('cards');
                            }}
                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-bold transition ${
                                mobileViewMode === 'cards' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500'
                            }`}
                        >
                            <CalendarDays size={14} />
                            <span>Calendario</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                hasManualMobileViewRef.current = true;
                                setMobileViewMode('grid');
                            }}
                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-bold transition ${
                                mobileViewMode === 'grid' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500'
                            }`}
                        >
                            <LayoutGrid size={14} />
                            <span>Grilla</span>
                        </button>
                    </div>
                </div>

                {/* Conflictos en móvil */}
                {activeConflictWarnings.length > 0 && (
                    <div className="bg-red-50 text-red-700 px-3 py-2 rounded-lg border border-red-200 text-xs font-bold flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                            <AlertTriangle size={14} className="text-red-500 animate-pulse shrink-0" />
                            <span>{activeConflictWarnings.reduce((acc, w) => acc + w.totalConflictos, 0)} Conflictos de turno</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setSummaryModalState({
                                isOpen: true,
                                result: {
                                    success: 0,
                                    conflicts: activeConflictWarnings.flatMap(w => {
                                        const emp = employees.find(e => e.id === w.colaboradorId);
                                        const name = emp ? `${emp.firstName} ${emp.lastNamePaterno}` : 'Colaborador';
                                        return w.conflictos.map((c: any) => `Conflicto: ${name} en: ${c.sucursalNombreA} y ${c.sucursalNombreB} (${c.fecha})`);
                                    }),
                                    technicalErrors: [],
                                    newTokens: {},
                                    failedColabIds: [],
                                    conflictCheckPending: false
                                }
                            })}
                            className="text-xs text-red-700 underline shrink-0"
                        >
                            Ver detalles
                        </button>
                    </div>
                )}

                {/* Controles de Sucursal y Mes */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5">
                            <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0">
                                <button
                                    type="button"
                                    onClick={handlePrevSite}
                                    className="p-1.5 hover:bg-white hover:text-blue-600 rounded text-slate-600 transition"
                                    title="Sucursal Anterior"
                                >
                                    <ChevronUp size={16} />
                                </button>
                                <button
                                    type="button"
                                    onClick={handleNextSite}
                                    className="p-1.5 hover:bg-white hover:text-blue-600 rounded text-slate-600 transition"
                                    title="Sucursal Siguiente"
                                >
                                    <ChevronDown size={16} />
                                </button>
                            </div>

                            <div className="relative flex-1 min-w-0" ref={siteSearchRef}>
                                <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 z-10 pointer-events-none" />
                                <input
                                    type="text"
                                    className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white text-slate-800 font-medium"
                                    placeholder="Buscar sucursal..."
                                    value={siteInputValue}
                                    onFocus={() => {
                                        setSiteInputValue('');
                                        setShowSiteList(true);
                                    }}
                                    onChange={(e) => {
                                        setSiteInputValue(e.target.value);
                                        setShowSiteList(true);
                                        const selectedSite = filteredSitesForUser.find(s => s.name === e.target.value);
                                        if (selectedSite) {
                                            setSelectedSiteId(selectedSite.id);
                                        }
                                    }}
                                />
                                {showSiteList && (
                                    <div className="absolute top-full left-0 w-full mt-1 bg-white border border-slate-200 rounded-lg shadow-2xl max-h-[45vh] overflow-y-auto z-[120]">
                                        {filteredSitesForUser
                                            .filter(s => normalizeText(s.name).includes(normalizeText(siteInputValue)))
                                            .map(site => (
                                            <div
                                                key={site.id}
                                                className="px-3.5 py-2.5 hover:bg-blue-50 active:bg-blue-100 cursor-pointer border-b border-slate-50 last:border-0"
                                                onClick={() => {
                                                    setSelectedSiteId(site.id);
                                                    setSiteInputValue(site.name);
                                                    setShowSiteList(false);
                                                }}
                                            >
                                                <div className="text-sm font-bold text-slate-700">{site.name}</div>
                                                <div className="text-[10px] text-slate-400">{site.address}</div>
                                            </div>
                                        ))}
                                        {filteredSitesForUser.filter(s => normalizeText(s.name).includes(normalizeText(siteInputValue))).length === 0 && (
                                            <div className="p-4 text-xs text-slate-400 italic text-center">
                                                No hay sucursales que coincidan
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-0.5 text-xs text-slate-600 font-medium">
                            <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                    type="checkbox"
                                    className="rounded text-blue-600 focus:ring-blue-500"
                                    checked={includeFalabella}
                                    onChange={(e) => {
                                        setIncludeFalabella(e.target.checked);
                                        if (!e.target.checked) setOnlyFalabella(false);
                                    }}
                                />
                                Incluir Falabella
                            </label>
                            <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                    type="checkbox"
                                    className="rounded text-blue-600 focus:ring-blue-500"
                                    checked={onlyFalabella}
                                    onChange={(e) => {
                                        setOnlyFalabella(e.target.checked);
                                        if (e.target.checked) setIncludeFalabella(true);
                                    }}
                                />
                                Solo Falabella
                            </label>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                        <div className="flex items-center justify-between bg-white border border-slate-200 rounded-lg p-1 flex-1 min-w-[165px]">
                            <button type="button" onClick={handlePrevMonth} className="p-1.5 hover:bg-slate-100 rounded text-slate-500">
                                <ChevronLeft size={18} />
                            </button>
                            <span className="px-2 text-xs sm:text-sm font-bold text-slate-800 text-center uppercase truncate">
                                {currentDate.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' })}
                            </span>
                            <button type="button" onClick={handleNextMonth} className="p-1.5 hover:bg-slate-100 rounded text-slate-500">
                                <ChevronRight size={18} />
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => setIsManageStaffOpen(true)}
                            className="flex items-center gap-1.5 px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition shrink-0"
                            title="Gestionar Dotación"
                        >
                            <Users size={15} />
                            <span>Dotación</span>
                        </button>

                        {!isEditMode ? (
                            <button
                                type="button"
                                onClick={() => setIsEditMode(true)}
                                className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2 bg-yellow-400 hover:bg-yellow-500 active:scale-[0.99] text-yellow-950 rounded-lg shadow-sm font-black text-xs transition"
                            >
                                <Edit3 size={15} />
                                <span>PROGRAMAR / EDITAR</span>
                            </button>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-lg text-xs font-black">
                                <Edit3 size={13} /> Editando
                            </span>
                        )}
                    </div>
                </div>
            </div>
            )}

            {/* Fase 3: Resumen Mensual */}
            <MonthContractSummary
                totalTurnos={monthSummary.totalTurnos}
                sinContrato={monthSummary.sinContrato}
                otraSucursal={monthSummary.otraSucursal}
                multiples={monthSummary.multiples}
            />

            {/* Barra adhesiva de edición en móvil (siempre accesible al desplazarse) */}
            {isMobileViewport && isEditMode && (
                <div className="sticky top-0 z-40 bg-white/95 backdrop-blur-md p-2.5 rounded-xl shadow-md border-2 border-blue-200 space-y-2">
                    <div className="grid grid-cols-7 gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                        <button
                            type="button"
                            onClick={() => setActiveTool('programado')}
                            className={`py-2 rounded-lg text-xs font-black flex items-center justify-center transition ${activeTool === 'programado' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-200'}`}
                            title="Turno Día (X)"
                        >
                            X
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTool('noche')}
                            className={`py-2 rounded-lg text-xs font-black flex items-center justify-center transition ${activeTool === 'noche' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-200'}`}
                            title="Turno Noche (N)"
                        >
                            N
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTool('descanso')}
                            className={`py-2 rounded-lg text-xs font-black flex items-center justify-center transition ${activeTool === 'descanso' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-200'}`}
                            title="Descanso (D)"
                        >
                            D
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTool('asistio_manual')}
                            className={`py-2 rounded-lg text-xs font-black flex items-center justify-center transition ${activeTool === 'asistio_manual' ? 'bg-green-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-200'}`}
                            title="Asistencia Manual (✓)"
                        >
                            ✓
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTool('ausente')}
                            className={`py-2 rounded-lg text-xs font-black flex items-center justify-center transition ${activeTool === 'ausente' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-200'}`}
                            title="Ausente (A)"
                        >
                            A
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTool('eraser')}
                            className={`py-2 rounded-lg text-xs font-black flex items-center justify-center transition ${activeTool === 'eraser' ? 'bg-red-500 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-200'}`}
                            title="Borrar casilla"
                        >
                            <Eraser size={15} />
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTool('nota')}
                            className={`py-2 rounded-lg text-xs font-black flex items-center justify-center transition ${activeTool === 'nota' ? 'bg-amber-500 text-white shadow-sm' : 'text-amber-600 hover:bg-amber-100'}`}
                            title="Añadir Nota"
                        >
                            <StickyNote size={15} />
                        </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 min-w-0">
                            <span className="text-slate-400">Herramienta:</span>
                            <span className="text-blue-700 font-black truncate">{TOOL_LABELS[activeTool]}</span>
                            {pendingCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black shrink-0">
                                    {pendingCount} pendiente{pendingCount > 1 ? 's' : ''}
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-2 ml-auto shrink-0">
                            <button
                                type="button"
                                onClick={discardChanges}
                                className="flex items-center gap-1 px-3 py-1.5 text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg font-bold transition"
                            >
                                <XCircle size={15} />
                                <span>Cancelar</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => saveChanges(false)}
                                disabled={isSaving}
                                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-black transition ${
                                    isSaving
                                        ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                                        : 'bg-green-500 hover:bg-green-600 text-white shadow-sm'
                                }`}
                            >
                                {isSaving ? (
                                    <>
                                        <div className="w-3.5 h-3.5 border-2 border-slate-500 border-t-transparent rounded-full animate-spin"></div>
                                        <span>GUARDANDO...</span>
                                    </>
                                ) : (
                                    <>
                                        <Save size={15} />
                                        <span>GUARDAR</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>

                    {conflictError && (
                        <div className="px-3 py-2 bg-red-50 border border-red-300 text-red-700 rounded-lg text-xs font-medium flex items-start gap-2">
                            <XCircle size={14} className="mt-0.5 shrink-0 text-red-500" />
                            <span>{conflictError}</span>
                        </div>
                    )}
                </div>
            )}

            {/* Vista Móvil por Tarjetas / Calendario Mensual (sin scroll horizontal) */}
            {isMobileViewport && mobileViewMode === 'cards' ? (
                <div className="space-y-3">
                    {finalVisibleEmployees.length === 0 ? (
                        <div className="bg-white rounded-xl border border-slate-200 p-6 text-center space-y-3 shadow-sm">
                            <Users size={28} className="mx-auto text-slate-300" />
                            <p className="text-sm font-bold text-slate-600">No hay colaboradores asignados a esta sucursal.</p>
                            {selectedSiteId && (
                                <button
                                    type="button"
                                    onClick={() => setIsManageStaffOpen(true)}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-black shadow-sm"
                                >
                                    <Plus size={14} /> Gestionar Dotación
                                </button>
                            )}
                        </div>
                    ) : (
                        finalVisibleEmployees.map((emp, empIdx) => {
                            const isCollapsed = collapsedEmpIds.has(emp.id);
                            let shiftCount = 0;
                            let restCount = 0;
                            let hasUnsaved = false;

                            days.forEach(d => {
                                const st = getCellStatus(emp.id, d);
                                if (st.type === 'programado' || st.type === 'noche' || st.type === 'digital' || st.type === 'manual_present') {
                                    shiftCount++;
                                } else if (st.type === 'descanso') {
                                    restCount++;
                                }
                                if (pendingChanges[getCellKey(emp.id, d)] !== undefined) {
                                    hasUnsaved = true;
                                }
                            });

                            return (
                                <div key={emp.id} className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                                    {/* Cabecera tarjeta colaborador */}
                                    <div className="p-3 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-2">
                                        <button
                                            type="button"
                                            onClick={() => toggleEmpCardCollapse(emp.id)}
                                            className="flex-1 min-w-0 text-left space-y-1"
                                        >
                                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                                <span className="text-sm font-black text-slate-800 truncate">
                                                    {emp.firstName} {emp.lastNamePaterno}
                                                </span>
                                                <span className="text-[11px] font-mono text-slate-400">{emp.rut}</span>
                                                {hasUnsaved && (
                                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                                        Sin guardar
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                                                    {shiftCount} turno{shiftCount === 1 ? '' : 's'}
                                                </span>
                                                {restCount > 0 && (
                                                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100">
                                                        {restCount} desc.
                                                    </span>
                                                )}
                                                <ContractStatusBadge
                                                    estado={getEmployeeWorstContractState(emp.id)}
                                                    contrato={getEmployeeActiveContrato(emp.id)}
                                                    contratoVencido={getEmployeeExpiredContrato(emp.id)}
                                                />
                                            </div>
                                        </button>

                                        <div className="flex items-center gap-1 shrink-0">
                                            {isEditMode && (
                                                <>
                                                    <button
                                                        type="button"
                                                        disabled={empIdx === 0}
                                                        onClick={() => shiftEmployeeOrder(emp.id, -1)}
                                                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-blue-600 disabled:opacity-30"
                                                        title="Mover arriba"
                                                    >
                                                        <ChevronUp size={15} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={empIdx === finalVisibleEmployees.length - 1}
                                                        onClick={() => shiftEmployeeOrder(emp.id, 1)}
                                                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-blue-600 disabled:opacity-30"
                                                        title="Mover abajo"
                                                    >
                                                        <ChevronDown size={15} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemoveEmployeeFromSite(emp.id)}
                                                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition"
                                                        title="Quitar de esta sucursal"
                                                    >
                                                        <UserMinus size={16} />
                                                    </button>
                                                </>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => toggleEmpCardCollapse(emp.id)}
                                                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 transition"
                                                aria-label={isCollapsed ? 'Expandir calendario' : 'Contraer calendario'}
                                            >
                                                {isCollapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
                                            </button>
                                        </div>
                                    </div>

                                    {/* Calendario mensual 7 columnas */}
                                    {!isCollapsed && (
                                        <div className="p-2.5 sm:p-3">
                                            {isEditMode && (
                                                <p className="text-[11px] font-semibold text-blue-600 mb-2">
                                                    Toca un día para aplicar: <span className="font-black">{TOOL_LABELS[activeTool]}</span>
                                                </p>
                                            )}
                                            <div className="grid grid-cols-7 gap-1 text-center mb-1">
                                                {WEEKDAYS_MON_FIRST.map((wd, idx) => (
                                                    <div
                                                        key={wd}
                                                        className={`text-[10px] font-black uppercase py-0.5 ${idx >= 5 ? 'text-rose-500' : 'text-slate-400'}`}
                                                    >
                                                        {wd}
                                                    </div>
                                                ))}
                                            </div>
                                            <div className="grid grid-cols-7 gap-1">
                                                {Array.from({ length: firstWeekdayOffset }).map((_, emptyIdx) => (
                                                    <div key={`pad-${emp.id}-${emptyIdx}`} className="h-12" />
                                                ))}
                                                {days.map(day => {
                                                    const status = getCellStatus(emp.id, day);
                                                    const dateStr = formatDateKey(day);
                                                    const cellKey = getCellKey(emp.id, day);
                                                    const isConflict = conflictingCells.has(`${emp.id}_${dateStr}`);
                                                    const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                                                    const notaForCell = notasMap[cellKey];
                                                    const isPending = pendingChanges[cellKey] !== undefined;

                                                    let tileBg = isWeekend ? 'bg-rose-50/40 border-slate-100' : 'bg-slate-50/50 border-slate-100';
                                                    if (status.type === 'programado') tileBg = 'bg-blue-50 border-blue-200';
                                                    else if (status.type === 'noche') tileBg = 'bg-indigo-50 border-indigo-200';
                                                    else if (status.type === 'descanso') tileBg = 'bg-emerald-50 border-emerald-200';
                                                    else if (status.type === 'trasladado') tileBg = 'bg-orange-50 border-orange-200';
                                                    else if (status.type === 'digital' || status.type === 'manual_present') {
                                                        tileBg = status.programmedStatus === 'noche'
                                                            ? 'bg-blue-600 border-blue-700 text-white'
                                                            : 'bg-green-50 border-green-300';
                                                    } else if (status.type === 'manual_absent') tileBg = 'bg-rose-50 border-rose-200';

                                                    const isDarkTile = (status.type === 'digital' || status.type === 'manual_present') && status.programmedStatus === 'noche';

                                                    return (
                                                        <button
                                                            key={day.toISOString()}
                                                            type="button"
                                                            onClick={() => {
                                                                if (isEditMode) {
                                                                    applyEditCellAction(emp.id, day, status.type);
                                                                } else {
                                                                    handleCellClick(emp.id, day);
                                                                }
                                                            }}
                                                            className={`h-12 w-full rounded-lg border flex flex-col items-center justify-center relative transition active:scale-95 ${tileBg} ${
                                                                isConflict ? 'ring-2 ring-red-500' : isPending ? 'ring-2 ring-amber-400' : ''
                                                            }`}
                                                        >
                                                            {notaForCell && (
                                                                <span className="absolute top-0.5 right-0.5 w-0 h-0 border-t-[7px] border-t-amber-500 border-l-[7px] border-l-transparent" />
                                                            )}
                                                            {isConflict && (
                                                                <AlertTriangle size={10} className="absolute top-0.5 left-0.5 text-red-600" />
                                                            )}

                                                            <span
                                                                className={`text-[10px] font-bold leading-none mb-0.5 ${
                                                                    isDarkTile ? 'text-blue-100' : isWeekend ? 'text-rose-500' : 'text-slate-400'
                                                                }`}
                                                            >
                                                                {day.getDate()}
                                                            </span>

                                                            {status.type === 'programado' && <span className="text-sm font-black text-blue-700 leading-none">X</span>}
                                                            {status.type === 'noche' && <span className="text-sm font-black text-indigo-700 leading-none">N</span>}
                                                            {status.type === 'descanso' && <span className="text-sm font-black text-emerald-700 leading-none">D</span>}
                                                            {status.type === 'trasladado' && <ArrowRightLeft size={14} className="text-orange-600" />}
                                                            {status.type === 'digital' && (
                                                                <Circle size={13} className={isDarkTile ? 'text-green-300' : 'text-green-500'} fill="currentColor" />
                                                            )}
                                                            {status.type === 'manual_present' && (
                                                                <CheckCircle2 size={15} className={isDarkTile ? 'text-green-300' : 'text-green-600'} />
                                                            )}
                                                            {status.type === 'manual_absent' && <span className="text-sm font-black text-rose-600 leading-none">A</span>}
                                                            {status.type === 'empty' && (
                                                                <span className="text-xs font-bold text-slate-300 leading-none">{isEditMode ? '+' : '·'}</span>
                                                            )}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    )}

                    {selectedSiteId && finalVisibleEmployees.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setIsManageStaffOpen(true)}
                            className="w-full py-3 bg-white hover:bg-blue-50 border border-dashed border-blue-300 rounded-xl flex items-center justify-center gap-2 text-blue-600 font-black text-xs uppercase tracking-wide shadow-sm transition"
                        >
                            <Plus size={16} />
                            <span>Agregar / gestionar colaboradores</span>
                        </button>
                    )}
                </div>
            ) : (
            /* Main Table */
            <div
                style={isMobileViewport ? { minHeight: '260px', maxHeight: '72vh' } : undefined}
                className={`${isMobileViewport ? '' : 'flex-1'} overflow-hidden bg-white rounded-xl shadow-sm border border-slate-200 flex flex-col`}
            >
                <div className="overflow-auto flex-1 custom-scrollbar">
                    <table className="w-full border-collapse">
                        <thead className="sticky top-0 z-30 bg-white shadow-sm">
                            <tr>
                                <th className={`sticky left-0 z-40 bg-slate-50 border-b border-r border-slate-200 text-left shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] ${isMobileViewport ? 'p-2.5 min-w-[140px] max-w-[155px] sm:min-w-[185px] sm:max-w-[205px]' : 'p-4 min-w-[250px]'}`}>
                                    <span className="text-xs font-black text-slate-400 uppercase tracking-widest block mb-1">Personal</span>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-bold text-slate-300 truncate">📋 LISTA MAESTRA</span>
                                        <button
                                            onClick={() => setIsManageStaffOpen(true)}
                                            className="p-1.5 bg-blue-50 text-blue-600 rounded hover:bg-blue-100 transition shrink-0"
                                            title="Gestionar Dotación"
                                        >
                                            <Users size={14} />
                                        </button>
                                    </div>
                                </th>
                                {days.map(day => {
                                    const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                                    return (
                                        <th key={day.toISOString()} className={`min-w-[40px] px-1 py-1 text-center border-b border-slate-100 ${isWeekend ? 'bg-red-50 text-red-600' : 'bg-white text-slate-600'}`}>
                                            <div className="text-[10px] uppercase font-bold">{day.toLocaleDateString('es-CL', { weekday: 'narrow' })}</div>
                                            <div className="text-sm font-black">{day.getDate()}</div>
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {finalVisibleEmployees.map((emp, empIdx) => (
                                <tr
                                    key={emp.id}
                                    onDragOver={(e) => {
                                        if (isEditMode && rowDragId) {
                                            e.preventDefault();
                                            e.dataTransfer.dropEffect = 'move';
                                            if (rowDragOverId !== emp.id) {
                                                setRowDragOverId(emp.id);
                                            }
                                        }
                                    }}
                                    onDragLeave={(e) => {
                                        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                                        if (rowDragOverId === emp.id) {
                                            setRowDragOverId(null);
                                        }
                                    }}
                                    onDrop={(e) => {
                                        if (isEditMode && rowDragId) {
                                            e.preventDefault();
                                            if (rowDragId !== emp.id) {
                                                moveEmployeeInOrder(rowDragId, emp.id);
                                            }
                                            setRowDragId(null);
                                            setRowDragOverId(null);
                                        }
                                    }}
                                    className={`hover:bg-slate-50 transition-colors ${
                                        isEditMode && rowDragId === emp.id ? 'opacity-40 bg-blue-50/40' : ''
                                    } ${
                                        isEditMode && rowDragOverId === emp.id && rowDragId !== emp.id ? 'bg-blue-50/30' : ''
                                    }`}
                                >
                                    <td
                                        className={`sticky left-0 z-20 border-r border-slate-100 ${isMobileViewport ? 'p-2 min-w-[140px] max-w-[155px] sm:min-w-[185px] sm:max-w-[205px]' : 'p-3'} shadow-[2px_0_5px_-2px_rgba(0,0,0,0.05)] transition-colors ${
                                            isEditMode && rowDragOverId === emp.id && rowDragId !== emp.id
                                                ? 'bg-blue-50/90 border-t-2 border-t-blue-500'
                                                : isEditMode && rowDragId === emp.id
                                                    ? 'bg-slate-100/90'
                                                    : 'bg-white'
                                        }`}
                                    >
                                        <div className={`flex ${isMobileViewport ? 'flex-col items-stretch gap-1' : 'items-center justify-between gap-2'} group`}>
                                            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                                                {isEditMode && (
                                                    <div className="flex items-center gap-0.5 shrink-0 bg-slate-50 border border-slate-200/80 rounded-md p-0.5 shadow-sm">
                                                        {!isMobileViewport && (
                                                        <div
                                                            draggable
                                                            onDragStart={(e) => {
                                                                setRowDragId(emp.id);
                                                                e.dataTransfer.effectAllowed = 'move';
                                                                e.dataTransfer.setData('text/plain', emp.id);
                                                            }}
                                                            onDragEnd={() => {
                                                                setRowDragId(null);
                                                                setRowDragOverId(null);
                                                            }}
                                                            className="text-slate-400 hover:text-slate-700 cursor-grab active:cursor-grabbing p-1 rounded hover:bg-slate-200/60 transition select-none"
                                                            title="Arrastra para reordenar"
                                                        >
                                                            <GripVertical size={14} />
                                                        </div>
                                                        )}
                                                        <div className="flex flex-col -space-y-1">
                                                            <button
                                                                type="button"
                                                                disabled={empIdx === 0}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    shiftEmployeeOrder(emp.id, -1);
                                                                }}
                                                                className="p-0.5 text-slate-400 hover:text-blue-600 disabled:opacity-20 disabled:hover:text-slate-400 transition rounded"
                                                                title="Mover arriba"
                                                            >
                                                                <ChevronUp size={12} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={empIdx === finalVisibleEmployees.length - 1}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    shiftEmployeeOrder(emp.id, 1);
                                                                }}
                                                                className="p-0.5 text-slate-400 hover:text-blue-600 disabled:opacity-20 disabled:hover:text-slate-400 transition rounded"
                                                                title="Mover abajo"
                                                            >
                                                                <ChevronDown size={12} />
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}
                                                <div className="flex flex-col min-w-0">
                                                    <span className={`${isMobileViewport ? 'text-xs sm:text-sm' : 'text-sm'} font-bold text-slate-800 truncate`}>{emp.firstName} {emp.lastNamePaterno}</span>
                                                    <span className="text-[10px] font-mono text-slate-400">{emp.rut}</span>
                                                </div>
                                            </div>
                                            <div className={`flex ${isMobileViewport ? 'flex-row items-center justify-between' : 'flex-col items-end'} gap-1 shrink-0`}>
                                                {isEditMode && (
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); handleRemoveEmployeeFromSite(emp.id); }}
                                                        className="p-1 text-red-400 hover:text-red-600 hover:bg-red-50 rounded transition shrink-0"
                                                        title="Quitar de esta sucursal"
                                                    >
                                                        <UserMinus size={15} />
                                                    </button>
                                                )}
                                                <ContractStatusBadge
                                                    estado={getEmployeeWorstContractState(emp.id)}
                                                    contrato={getEmployeeActiveContrato(emp.id)}
                                                    contratoVencido={getEmployeeExpiredContrato(emp.id)}
                                                />
                                            </div>
                                        </div>
                                    </td>
                                    {days.map(day => {
                                        const status = getCellStatus(emp.id, day);
                                        const dateStr = formatDateKey(day);
                                        const isConflict = conflictingCells.has(`${emp.id}_${dateStr}`);
                                        const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                                        const cellKey = getCellKey(emp.id, day);
                                        const notaForCell = notasMap[cellKey];
                                        return (
                                            <td
                                                key={day.toISOString()}
                                                onPointerDown={(e) => {
                                                    lastPointerTypeRef.current = e.pointerType || 'mouse';
                                                    if (isEditMode && e.pointerType === 'mouse') {
                                                        handleCellMouseDown(emp.id, day, status.type);
                                                    }
                                                }}
                                                onPointerEnter={(e) => {
                                                    if (isEditMode && e.pointerType === 'mouse') {
                                                        handleCellMouseEnter(emp.id, day);
                                                    }
                                                }}
                                                onClick={() => {
                                                    if (isEditMode) {
                                                        if (lastPointerTypeRef.current !== 'mouse') {
                                                            applyEditCellAction(emp.id, day, status.type);
                                                        }
                                                    } else {
                                                        handleCellClick(emp.id, day);
                                                    }
                                                }}
                                                className={`
                                            p-1 text-center border-r border-slate-50 cursor-pointer transition-all duration-200 relative
                                            ${isEditMode ? 'hover:bg-blue-50 cursor-crosshair' : 'hover:bg-slate-100'}
                                            ${isWeekend && status.type === 'empty' ? 'bg-red-50/30' : ''}
                                        `}
                                            >
                                                {/* Indicador de Nota */}
                                                {notaForCell && (
                                                    <div 
                                                        className="absolute top-1 right-1 w-0 h-0 border-t-[8px] border-t-amber-500 border-l-[8px] border-l-transparent z-10 pointer-events-auto"
                                                        title={`Nota de ${notaForCell.author || 'Usuario'}:\n${notaForCell.nota}`}
                                                    ></div>
                                                )}

                                                <div className={`w-full h-10 flex items-center justify-center rounded-lg relative group pointer-events-none ${isConflict ? 'ring-2 ring-red-500 bg-red-50' : ''}`}>
                                                    {isConflict && (
                                                        <div className="absolute -top-1 -right-1 z-10 text-red-500 bg-white rounded-full p-px shadow-sm" title="Conflicto de turno detectado con otra instalación">
                                                            <AlertTriangle size={12} className="fill-red-100" />
                                                        </div>
                                                    )}
                                                    {status.type === 'programado' && (
                                                        <div className="w-8 h-8 flex items-center justify-center bg-blue-100 text-blue-600 rounded font-black text-sm">
                                                            X
                                                        </div>
                                                    )}
                                                    {status.type === 'noche' && (
                                                        <div className="w-8 h-8 flex items-center justify-center bg-blue-50 text-blue-700 rounded font-black text-sm border border-blue-200">
                                                            N
                                                        </div>
                                                    )}
                                                    {status.type === 'descanso' && (
                                                        <div className="w-8 h-8 flex items-center justify-center bg-emerald-50 text-emerald-700 rounded font-black text-sm border border-emerald-100 shadow-sm">
                                                            D
                                                        </div>
                                                    )}
                                                    {status.type === 'trasladado' && (
                                                        <div className="w-8 h-8 flex items-center justify-center bg-orange-50 text-orange-600 rounded font-black text-sm border border-orange-100 shadow-sm relative overflow-hidden" title="Trasladado a otra sucursal">
                                                            <ArrowRightLeft size={16} />
                                                        </div>
                                                    )}
                                                    {status.type === 'digital' && (
                                                        <div className={`w-8 h-8 flex items-center justify-center rounded border shadow-sm relative overflow-hidden ${status.programmedStatus === 'noche' ? 'bg-blue-600 border-blue-700' : 'bg-green-50 border-green-200'}`}>
                                                            <div className={`absolute top-0 right-0 w-2 h-2 rounded-full animate-pulse ${status.programmedStatus === 'noche' ? 'bg-green-400' : 'bg-green-500'}`}></div>
                                                            <Circle size={16} className={`${status.programmedStatus === 'noche' ? 'text-green-400' : 'text-green-500'}`} fill="currentColor" />
                                                        </div>
                                                    )}
                                                    {status.type === 'manual_present' && (
                                                        <div className={`w-8 h-8 flex items-center justify-center rounded border shadow-sm ${status.programmedStatus === 'noche' ? 'bg-blue-600 border-blue-700' : 'bg-green-100 border-green-300'}`}>
                                                            <CheckCircle2 size={18} className={`${status.programmedStatus === 'noche' ? 'text-green-300' : 'text-green-600'}`} />
                                                        </div>
                                                    )}
                                                    {status.type === 'manual_absent' && (
                                                        <div className="w-8 h-8 flex items-center justify-center bg-red-100 text-red-600 rounded font-black text-sm">
                                                            A
                                                        </div>
                                                    )}
                                                    {status.type === 'empty' && isEditMode && (
                                                        <div className="opacity-0 group-hover:opacity-100 text-slate-300">
                                                            <MoreHorizontal size={14} />
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}

                            {/* Agregar Colaborador Row */}
                            {selectedSiteId && (
                                <tr className="bg-slate-50/30">
                                    <td className={`sticky left-0 z-20 bg-slate-50 border-r border-slate-100 ${isMobileViewport ? 'p-2 min-w-[140px] max-w-[155px] sm:min-w-[185px] sm:max-w-[205px]' : 'p-3'}`}>
                                        <button
                                            onClick={() => setIsManageStaffOpen(true)}
                                            className="flex items-center gap-2 text-blue-600 hover:text-blue-700 font-black text-xs uppercase tracking-tighter transition group text-left"
                                        >
                                            <div className="p-1 bg-blue-100 text-blue-600 rounded group-hover:bg-blue-600 group-hover:text-white transition shrink-0">
                                                <Plus size={14} />
                                            </div>
                                            <span>Agregar nuevo colaborador</span>
                                        </button>
                                    </td>
                                    {days.map(day => (
                                        <td key={day.toISOString()} className="border-r border-slate-50 bg-slate-50/20"></td>
                                    ))}
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
            )}

            {/* Legend / Footer Instructions */}
            <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 flex flex-col lg:flex-row items-start lg:items-center gap-3 lg:gap-6 shrink-0 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] z-20">
                <div className="flex flex-col">
                    <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest italic">Instrucciones de Programación:</h3>
                    <p className="text-[10px] text-blue-500 font-bold uppercase mt-1 animate-pulse">
                        {isMobileViewport
                            ? '📱 Activa Programar / Editar, elige una herramienta y toca los días.'
                            : '💡 ¡NUEVO! Mantén el clic y arrastra para marcar varios días.'}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs font-bold text-slate-600">
                    <div className="flex items-center gap-1.5 sm:gap-2 bg-blue-50 px-2.5 sm:px-3 py-1.5 rounded-lg border border-blue-100">
                        <span className="w-5 h-5 flex items-center justify-center bg-blue-100 text-blue-700 rounded text-[10px] font-black">X</span>
                        <span>Programado</span>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2 bg-indigo-50 px-2.5 sm:px-3 py-1.5 rounded-lg border border-indigo-100">
                        <span className="w-5 h-5 flex items-center justify-center bg-indigo-100 text-indigo-700 rounded text-[10px] font-black">N</span>
                        <span>Turno Noche</span>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2 bg-emerald-50 px-2.5 sm:px-3 py-1.5 rounded-lg border border-emerald-100">
                        <span className="w-5 h-5 flex items-center justify-center bg-emerald-100 text-emerald-700 rounded text-[10px] font-black">D</span>
                        <span>Descanso</span>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2 bg-green-50 px-2.5 sm:px-3 py-1.5 rounded-lg border border-green-100">
                        <span className="w-5 h-5 flex items-center justify-center bg-green-100 text-green-700 rounded text-[10px] font-black">✓</span>
                        <span className="text-green-700">Asistió (Manual)</span>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2 bg-red-50 px-2.5 sm:px-3 py-1.5 rounded-lg border border-red-100">
                        <span className="w-5 h-5 flex items-center justify-center bg-red-100 text-red-600 rounded text-[10px] font-black">A</span>
                        <span className="text-red-700">{isMobileViewport ? 'Ausente' : '3 Clicks: Ausente'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 text-slate-400">
                        <Eraser size={14} />
                        <span>{isMobileViewport ? 'Limpiar casilla' : '4 Clicks: Limpiar'}</span>
                    </div>
                </div>

                <div className="lg:ml-auto flex items-center gap-2 flex-wrap">
                    <div className="w-3 h-3 rounded-full bg-yellow-400"></div>
                    <span className="text-[10px] font-black text-slate-400 uppercase">Planta: {sites.find(s => s.id == selectedSiteId)?.name || '...'}</span>
                    <button
                        onClick={() => setIsManageStaffOpen(true)}
                        className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-500 rounded transition"
                        title="Gestionar Dotación"
                    >
                        <Users size={16} />
                    </button>
                </div>
            </div>

            {/* Detail Modal (Read Mode) */}
            {detailModal.isOpen && detailModal.data && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-3 sm:p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[92vh] overflow-y-auto relative">
                        <div className="bg-blue-600 p-6 flex flex-col items-center text-white relative">
                            <button
                                onClick={() => setDetailModal(prev => ({ ...prev, isOpen: false }))}
                                className="absolute top-4 right-4 p-1 hover:bg-white/20 rounded-full transition"
                            >
                                <XCircle size={24} />
                            </button>
                            <div className="w-20 h-20 bg-white rounded-full p-1 shadow-lg mb-3">
                                <img
                                    src={detailModal.data.photoUrl || 'https://via.placeholder.com/150'}
                                    alt="Evidence"
                                    className="w-full h-full object-cover rounded-full bg-slate-200"
                                />
                            </div>
                            <h3 className="text-xl font-bold text-center">{detailModal.employeeName}</h3>
                            <div className="flex items-center gap-2 mt-2 bg-blue-700/50 px-3 py-1 rounded-full text-xs font-medium">
                                <CheckCircle2 size={14} className="text-green-300" />
                                Asistencia Digital Validada
                            </div>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="flex items-start gap-3">
                                <div className="p-2 bg-slate-100 rounded-lg text-slate-500">
                                    <CalendarIcon size={20} />
                                </div>
                                <div>
                                    <p className="text-xs text-slate-400 uppercase font-bold">Fecha y Hora</p>
                                    <p className="text-slate-800 font-medium">
                                        {detailModal.data.timestamp.toDate().toLocaleDateString('es-CL', {
                                            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
                                        })}
                                    </p>
                                    <p className="text-2xl font-black text-blue-600">
                                        {detailModal.data.timestamp.toDate().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-start gap-3">
                                <div className="p-2 bg-slate-100 rounded-lg text-slate-500">
                                    <MapPin size={20} />
                                </div>
                                <div>
                                    <p className="text-xs text-slate-400 uppercase font-bold">Geolocalización</p>
                                    {detailModal.data.gpsLocation ? (
                                        <>
                                            <p className="text-slate-800 font-medium text-sm">Lat: {detailModal.data.gpsLocation.lat}</p>
                                            <p className="text-slate-800 font-medium text-sm">Lng: {detailModal.data.gpsLocation.lng}</p>
                                            <a
                                                href={`https://www.google.com/maps/search/?api=1&query=${detailModal.data.gpsLocation.lat},${detailModal.data.gpsLocation.lng}`}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="text-xs text-blue-500 hover:underline mt-1 block"
                                            >
                                                Ver en Mapa
                                            </a>
                                        </>
                                    ) : (
                                        <p className="text-slate-500 italic text-sm">No disponible</p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {detailModal.nota && (
                            <div className="mx-6 mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200">
                                <div className="flex flex-col">
                                    <span className="text-[10px] font-black uppercase text-amber-700 tracking-wider mb-1">
                                        Nota adjunta ({detailModal.nota.autor})
                                    </span>
                                    <p className="text-sm text-amber-900 font-medium whitespace-pre-wrap">
                                        {detailModal.nota.texto}
                                    </p>
                                </div>
                            </div>
                        )}

                        <div className="p-4 bg-slate-50 border-t border-slate-100 text-center">
                            <button
                                onClick={() => setDetailModal(prev => ({ ...prev, isOpen: false }))}
                                className="text-sm font-bold text-slate-500 hover:text-slate-800 transition"
                            >
                                Cerrar Detalles
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Manage Staff Modal */}
            <ManageStaffModal
                isOpen={isManageStaffOpen}
                onClose={() => setIsManageStaffOpen(false)}
                currentSiteId={selectedSiteId}
                onSave={handleUpdateStaff}
            />

            {/* Modal de Entrada Manual */}
            {manualEntryPrompt && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-3 sm:p-4">
                    <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[92vh] overflow-y-auto animate-in zoom-in-95">
                        <div className="p-5 sm:p-8 space-y-5 sm:space-y-6">
                            <div className="text-center">
                                <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-4">
                                    <CheckCircle2 size={32} />
                                </div>
                                <h3 className="text-xl font-black text-slate-800 tracking-tight">Asistencia Manual</h3>
                                <p className="text-slate-500 text-sm mt-2">
                                    Selecciona el estado del turno para esta jornada.
                                </p>
                            </div>

                            <div className="grid grid-cols-1 gap-4">
                                <button
                                    onClick={() => {
                                        setPendingChanges(prev => ({ ...prev, [manualEntryPrompt.key]: 'asistio_manual' }));
                                        setManualEntryPrompt(null);
                                    }}
                                    className="p-6 bg-slate-50 hover:bg-emerald-50 border-2 border-slate-100 hover:border-emerald-200 rounded-2xl transition-all group text-left"
                                >
                                    <p className="font-black text-slate-700 group-hover:text-emerald-700">Turno Activo</p>
                                    <p className="text-xs text-slate-400 font-bold mt-1">El trabajador acaba de ingresar o está trabajando.</p>
                                </button>

                                <button
                                    onClick={() => {
                                        setPendingChanges(prev => ({ ...prev, [manualEntryPrompt.key]: 'asistio_manual_completed' }));
                                        setManualEntryPrompt(null);
                                    }}
                                    className="p-6 bg-slate-50 hover:bg-blue-50 border-2 border-slate-100 hover:border-blue-200 rounded-2xl transition-all group text-left"
                                >
                                    <p className="font-black text-slate-700 group-hover:text-blue-700">Turno Terminado</p>
                                    <p className="text-xs text-slate-400 font-bold mt-1">El turno ya finalizó y se registrará como completado.</p>
                                </button>
                            </div>

                            <button
                                onClick={() => setManualEntryPrompt(null)}
                                className="w-full py-4 text-slate-400 font-black uppercase tracking-widest text-xs hover:text-slate-600 transition-colors"
                            >
                                Cancelar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Fase 4: Modal de Traslado */}
            {transferModal && (
                <ShiftTransferModal
                    isOpen={transferModal.isOpen}
                    onClose={() => setTransferModal(null)}
                    colaboradorId={transferModal.colaboradorId}
                    colaboradorNombre={transferModal.colaboradorNombre}
                    colaboradorRut={transferModal.colaboradorRut}
                    sucursalOrigenId={transferModal.sucursalOrigenId}
                    sucursalOrigenNombre={transferModal.sucursalOrigenNombre}
                    fechasPreseleccionadas={[transferModal.fecha]}
                    onTransferComplete={(res) => {
                        console.log('Traslado completado:', res);
                        // El modal se cierra manualmente o se puede forzar:
                        // setTransferModal(null);
                    }}
                />
            )}
            {/* Fase 4: Modal de Acciones */}
            {actionModal && (
                <ShiftActionModal
                    isOpen={actionModal.isOpen}
                    onClose={() => setActionModal(null)}
                    shiftStatus={actionModal.shiftStatus}
                    requiereCobertura={actionModal.requiereCobertura}
                    colaboradorNombre={
                        employees.find(e => e.id === actionModal.empId)
                            ? `${employees.find(e => e.id === actionModal.empId)?.firstName} ${employees.find(e => e.id === actionModal.empId)?.lastNamePaterno}`
                            : 'Desconocido'
                    }
                    fecha={actionModal.fecha}
                    isConflict={actionModal.isConflict}
                    role={currentUser?.role}
                    onAction={async (action) => {
                        const emp = employees.find(e => e.id === actionModal.empId);
                        const site = sites.find(s => s.id == selectedSiteId);
                        if (!emp || !site) return;

                        if (action === 'delete') {
                            showConfirmation({
                                title: "Eliminar Turno",
                                message: "¿Está seguro que desea eliminar este turno? Esta acción no se puede deshacer.",
                                onConfirm: async () => {
                                    try {
                                        // ID en TurnosProgramados: prog_{siteId}_{empId}_{fecha}
                                        const turnosProgramadosId = `prog_${selectedSiteId}_${actionModal.empId}_${actionModal.fecha}`;
                                        // ID en programacion (legado): {fecha}_{empId}_{siteId}
                                        const programacionId = `${actionModal.fecha}_${actionModal.empId}_${selectedSiteId}`;
                                        await firestoreDeleteDoc(doc(db, 'TurnosProgramados', turnosProgramadosId)).catch(() => {});
                                        await firestoreDeleteDoc(doc(db, 'programacion', programacionId)).catch(() => {});
                                        // Fallback: si el shiftId guardado tiene un formato diferente
                                        if (actionModal.shiftId && actionModal.shiftId !== turnosProgramadosId && actionModal.shiftId !== programacionId) {
                                            await firestoreDeleteDoc(doc(db, 'programacion', actionModal.shiftId)).catch(() => {});
                                            await firestoreDeleteDoc(doc(db, 'TurnosProgramados', actionModal.shiftId)).catch(() => {});
                                        }
                                        // Limpiar el warning de conflicto para esta fecha
                                        await clearConflictForDate(actionModal.empId, actionModal.fecha);
                                        setActionModal(null);
                                    } catch (e) {
                                        console.error("Error al eliminar el turno:", e);
                                    }
                                }
                            });
                        } else if (action === 'force_assign') {
                            // turnoIdA/B en ConflictWarnings son IDs de TurnosProgramados con formato: prog_{sucursalId}_{empId}_{fecha}
                            const conflictInfo = activeConflictWarnings
                                .flatMap(w => w.conflictos)
                                .find((c: any) => c.fecha === actionModal.fecha);
                            
                            if (conflictInfo) {
                                // Determinar cuál turno pertenece a la OTRA sucursal usando sucursalIdA/B
                                const currentSiteStr = String(selectedSiteId);
                                let otherShiftId = '';
                                let otherSucursalNombre = '';
                                if (String(conflictInfo.sucursalIdA) !== currentSiteStr) {
                                    otherShiftId = conflictInfo.turnoIdA;
                                    otherSucursalNombre = conflictInfo.sucursalNombreA || '';
                                } else {
                                    otherShiftId = conflictInfo.turnoIdB;
                                    otherSucursalNombre = conflictInfo.sucursalNombreB || '';
                                }

                                if (otherShiftId) {
                                    showConfirmation({
                                        title: "Asignación Forzada",
                                        message: `Se eliminará el turno en "${otherSucursalNombre || 'la otra sucursal'}" y se conservará el turno actual. ¿Desea continuar?`,
                                        onConfirm: async () => {
                                            try {
                                                // otherShiftId es el ID de TurnosProgramados: prog_{siteId}_{empId}_{fecha}
                                                // El ID en programacion (legado) es: {fecha}_{empId}_{siteId}
                                                const parts = otherShiftId.replace(/^prog_/, '').split('_');
                                                // parts = [siteId, ...empIdParts, fecha] — la fecha está al final YYYY-MM-DD
                                                const otherFecha = parts[parts.length - 1];
                                                const otherSiteIdFromId = parts[0];
                                                const otherEmpIdFromId = parts.slice(1, -1).join('_');
                                                const otherLegacyId = `${otherFecha}_${otherEmpIdFromId}_${otherSiteIdFromId}`;
                                                await firestoreDeleteDoc(doc(db, 'TurnosProgramados', otherShiftId)).catch(() => {});
                                                await firestoreDeleteDoc(doc(db, 'programacion', otherLegacyId)).catch(() => {});
                                                // Limpiar el warning de conflicto para esta fecha
                                                await clearConflictForDate(actionModal.empId, actionModal.fecha);
                                                setActionModal(null);
                                            } catch (e) {
                                                console.error("Error al forzar la asignación:", e);
                                            }
                                        }
                                    });
                                } else {
                                    alert("No se pudo localizar el turno de la otra sucursal.");
                                }
                            } else {
                                alert("No se encontró información de conflicto para esta fecha. Intente recargar la página.");
                            }
                        } else if (action === 'transfer') {
                            setTransferModal({
                                isOpen: true,
                                colaboradorId: emp.id,
                                colaboradorNombre: `${emp.firstName} ${emp.lastNamePaterno}`,
                                colaboradorRut: emp.rut,
                                sucursalOrigenId: site.id,
                                sucursalOrigenNombre: site.name,
                                fecha: actionModal.fecha,
                            });
                        } else if (action === 'additional') {
                            setAdditionalModal({
                                isOpen: true,
                                colaboradorId: emp.id,
                                colaboradorNombre: `${emp.firstName} ${emp.lastNamePaterno}`,
                                fecha: actionModal.fecha
                            });
                        } else if (action === 'coverage') {
                            if (actionModal.shiftId) {
                                setCoverageModal({
                                    isOpen: true,
                                    vacanteTurnoId: actionModal.shiftId,
                                    sucursalId: site.id,
                                    fecha: actionModal.fecha
                                });
                            }
                        } else if (action === 'revert') {
                            if (actionModal.shiftId) {
                                showConfirmation({
                                    title: "Revertir Traslado",
                                    message: "¿Seguro que desea revertir este traslado? Esta acción intentará cancelar el turno destino y restaurar el turno origen.",
                                    onConfirm: async () => {
                                        try {
                                            const { getFunctions, httpsCallable } = await import('firebase/functions');
                                            const fns = getFunctions();
                                            const revertShiftTransfer = httpsCallable(fns, 'revertShiftTransfer');
                                            const res = await revertShiftTransfer({
                                                turnoOrigenId: actionModal.shiftId,
                                                motivo: 'Reversión solicitada desde UI'
                                            });
                                            const data = res.data as any;
                                            if (data.success) {
                                                console.log("Traslado revertido con éxito.");
                                            } else {
                                                alert(data.errorMessage || "Error al revertir.");
                                            }
                                        } catch (e: any) {
                                            console.error(e);
                                            alert(e.message || "Error de red.");
                                        }
                                    }
                                });
                            }
                        }
                    }}
                />
            )}

            {additionalModal && (
                <AdditionalShiftModal
                    isOpen={additionalModal.isOpen}
                    onClose={() => setAdditionalModal(null)}
                    colaboradorId={additionalModal.colaboradorId}
                    colaboradorNombre={additionalModal.colaboradorNombre}
                    fecha={additionalModal.fecha}
                />
            )}

            {/* Modal Informativo de Turno (solo lectura) */}
            {infoModal && (() => {
                const emp = employees.find(e => e.id === infoModal.empId);
                const site = sites.find(s => s.id == selectedSiteId);
                return (
                    <ShiftInfoModal
                        isOpen={infoModal.isOpen}
                        onClose={() => setInfoModal(null)}
                        colaboradorNombre={emp ? `${emp.firstName} ${emp.lastNamePaterno}` : 'Desconocido'}
                        colaboradorRut={emp?.rut}
                        colaboradorCargo={emp?.cargo}
                        colaboradorEmail={emp?.email}
                        fecha={infoModal.fecha}
                        shiftStatus={infoModal.shiftStatus}
                        sucursalNombre={site?.name}
                        isConflict={infoModal.isConflict}
                        shiftDetails={infoModal.shiftDetails}
                        nota={infoModal.nota}
                    />
                );
            })()}

            {coverageModal && (
                <VacancyCoverageModal
                    isOpen={coverageModal.isOpen}
                    onClose={() => setCoverageModal(null)}
                    vacanteTurnoId={coverageModal.vacanteTurnoId}
                    sucursalId={coverageModal.sucursalId}
                    fecha={coverageModal.fecha}
                />
            )}

            {summaryModalState.isOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl flex flex-col max-h-[90vh]">
                        <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50 rounded-t-2xl">
                            <h2 className="text-xl font-black text-slate-800">Resumen de Guardado</h2>
                            <button onClick={() => setSummaryModalState({ isOpen: false })} className="text-slate-400 hover:text-slate-600">
                                <XCircle size={24} />
                            </button>
                        </div>
                        <div className="p-6 overflow-y-auto space-y-6 flex-1 custom-scrollbar">
                            <div className="grid grid-cols-3 gap-4">
                                <div className="bg-green-50 rounded-xl p-4 border border-green-100 text-center">
                                    <div className="text-3xl font-black text-green-600">{summaryModalState.result?.success || 0}</div>
                                    <div className="text-xs font-bold text-green-700 uppercase mt-1">Exitosos</div>
                                </div>
                                <div className="bg-orange-50 rounded-xl p-4 border border-orange-100 text-center">
                                    <div className="text-3xl font-black text-orange-600">
                                        {(summaryModalState.result?.conflicts.length || 0) + (summaryModalState.contractAlerts?.length || 0)}
                                    </div>
                                    <div className="text-xs font-bold text-orange-700 uppercase mt-1">Conflictos</div>
                                </div>
                                <div className="bg-red-50 rounded-xl p-4 border border-red-100 text-center">
                                    <div className="text-3xl font-black text-red-600">{summaryModalState.result?.technicalErrors.length || 0}</div>
                                    <div className="text-xs font-bold text-red-700 uppercase mt-1">Errores Técnicos</div>
                                </div>
                            </div>

                            {summaryModalState.conflictCheckPending && (
                                <div className="bg-blue-50 text-blue-800 text-sm p-4 rounded-xl border border-blue-200 shadow-sm flex flex-col items-center justify-center">
                                    <div className="flex items-center gap-2 mb-2">
                                        <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                                        <h3 className="font-black uppercase text-blue-900">Guardado exitoso, verificando...</h3>
                                    </div>
                                    <p className="text-center mt-1">La planificación se ha guardado correctamente. El sistema está verificando posibles conflictos de solapamiento en segundo plano. Si se detectan, aparecerán como advertencias en la parte superior.</p>
                                </div>
                            )}

                            {(summaryModalState.contractAlerts && summaryModalState.contractAlerts.length > 0) && (
                                <div>
                                    <h3 className="text-sm font-black text-slate-800 uppercase mb-3 flex items-center gap-2">
                                        <AlertTriangle size={16} className="text-yellow-500" /> Alertas Contractuales (Canary)
                                    </h3>
                                    <ul className="space-y-2">
                                        {summaryModalState.contractAlerts.map((msg: string, idx: number) => (
                                            <li key={idx} className="bg-yellow-50/50 text-yellow-800 text-sm p-3 rounded-lg border border-yellow-200 font-medium shadow-sm">
                                                {msg}
                                            </li>
                                        ))}
                                    </ul>
                                    <p className="mt-3 text-xs text-slate-500 bg-slate-100 p-2 rounded-lg">
                                        En la etapa actual (Canary) puedes programar de todas formas. RRHH será notificado a través de la bitácora de excepciones de fase Shadow.
                                    </p>
                                </div>
                            )}

                            {summaryModalState.result && summaryModalState.result.conflicts.length > 0 && (
                                <div>
                                    <h3 className="text-sm font-black text-slate-800 uppercase mb-3 flex items-center gap-2">
                                        <AlertTriangle size={16} className="text-orange-500" /> Conflictos de Programación
                                    </h3>
                                    <ul className="space-y-2">
                                        {summaryModalState.result.conflicts.map((msg: string, idx: number) => (
                                            <li key={idx} className="bg-orange-50/50 text-orange-800 text-sm p-3 rounded-lg border border-orange-100">{msg}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {summaryModalState.result && summaryModalState.result.technicalErrors.length > 0 && (
                                <div>
                                    <h3 className="text-sm font-black text-slate-800 uppercase mb-3 flex items-center gap-2">
                                        <AlertCircle size={16} className="text-red-500" /> Errores Técnicos
                                    </h3>
                                    <ul className="space-y-2">
                                        {summaryModalState.result.technicalErrors.map((msg: string, idx: number) => (
                                            <li key={idx} className="bg-red-50/50 text-red-800 text-sm p-3 rounded-lg border border-red-100">{msg}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                        <div className="p-4 border-t border-slate-100 bg-slate-50 rounded-b-2xl flex justify-end">
                            <button
                                onClick={() => setSummaryModalState({ isOpen: false })}
                                className="px-6 py-2 bg-slate-700 text-white hover:bg-slate-800 font-bold rounded-lg transition-colors shadow-sm"
                            >
                                Cerrar
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* Note Modal */}
            {noteModal && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 backdrop-blur-sm p-3 sm:p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[92vh] overflow-y-auto animate-in fade-in duration-200">
                        <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-amber-50">
                            <h3 className="text-sm font-bold text-amber-900 flex items-center gap-2">
                                <StickyNote size={16} />
                                {noteModal.id ? 'Editar Nota' : 'Añadir Nota'}
                            </h3>
                            <button onClick={() => setNoteModal(null)} className="text-amber-500 hover:text-amber-700">
                                <XCircle size={18} />
                            </button>
                        </div>
                        <div className="p-4">
                            <p className="text-xs text-slate-500 mb-2 font-medium">
                                Escribe los detalles o recordatorios para esta casilla.
                            </p>
                            <textarea
                                value={noteModal.currentNote}
                                onChange={(e) => setNoteModal(prev => prev ? { ...prev, currentNote: e.target.value } : null)}
                                className="w-full border border-slate-200 rounded-lg p-3 text-sm focus:ring-2 focus:ring-amber-500 outline-none resize-none min-h-[100px] shadow-inner text-slate-700"
                                placeholder="Escribe aquí..."
                                autoFocus
                            ></textarea>
                        </div>
                        <div className="p-4 border-t border-slate-100 flex justify-between items-center bg-slate-50">
                            {noteModal.id ? (
                                <button
                                    onClick={handleDeleteNote}
                                    className="text-red-500 hover:text-red-600 text-xs font-bold px-3 py-2 rounded hover:bg-red-50 transition"
                                >
                                    Eliminar Nota
                                </button>
                            ) : <div></div>}
                            
                            <div className="flex gap-2">
                                <button onClick={() => setNoteModal(null)} className="px-4 py-2 text-slate-500 text-xs font-bold hover:bg-slate-200 rounded-lg">Cancelar</button>
                                <button
                                    onClick={handleSaveNote}
                                    disabled={!noteModal.currentNote.trim()}
                                    className="px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm"
                                >
                                    Guardar Nota
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ShiftManagement;
