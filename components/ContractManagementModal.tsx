import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  FileText,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Building,
  Briefcase,
  Clock,
  Link2,
  CalendarClock,
  Search,
  User,
  UserX,
  StickyNote
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { Contrato, EstadoContrato, EstadoDocumental, OrigenRegistroContrato } from '../types/phase1';
import { Employee } from '../types';
import { deleteField } from 'firebase/firestore';
import { formatDateDDMMYYYY, normalizeText } from '../lib/textUtils';
import {
  isPartTimeContractType,
  shouldSupersedeContract,
  sortContractsByPriority
} from '../lib/phase3/contratosService';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  mode?: 'create' | 'renew' | 'edit' | 'link_doc';
  preselectedEmployee?: Employee | null;
  contratoAnterior?: Contrato | null;
  contratoToEdit?: Contrato | null;
  onSuccess?: (contratoId: string) => void;
}

const DEFAULT_CARGO = 'Guardia de Seguridad';
const VALID_CONTRACT_TYPES = ['Plazo Fijo', 'Part-Time', 'Obra y Faena', 'Indefinido'];

function normalizeContractType(raw?: string): string {
  if (!raw) return 'Plazo Fijo';
  if (VALID_CONTRACT_TYPES.includes(raw)) return raw;
  const lower = raw.toLowerCase();
  if (lower.includes('part')) return 'Part-Time';
  if (lower.includes('faena') || lower.includes('obra')) return 'Obra y Faena';
  if (lower.includes('indefinido')) return 'Indefinido';
  return 'Plazo Fijo';
}

/** Obra y Faena e Indefinido no tienen fecha de término: permanecen vigentes hasta que finalice la obra o el vínculo. */
function isOpenEndedContractType(tipo?: string): boolean {
  const lower = (tipo || '').toLowerCase();
  return lower.includes('indefinido') || lower.includes('faena') || lower.includes('obra');
}

export const ContractManagementModal: React.FC<Props> = ({
  isOpen,
  onClose,
  mode = 'create',
  preselectedEmployee = null,
  contratoAnterior = null,
  contratoToEdit = null,
  onSuccess
}) => {
  const {
    employees,
    sites,
    contratos,
    digitalDocuments,
    createContrato,
    updateContrato,
    renewContrato,
    linkDocumentToContract,
    updateEmployee,
    showNotification,
    currentUser
  } = useAppStore();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workerSearch, setWorkerSearch] = useState('');
  const [siteSearch, setSiteSearch] = useState('');
  const [regularizationAction, setRegularizationAction] = useState<'vigente' | 'desvinculado'>('vigente');

  const isRegularizationMode = mode === 'create' || mode === 'renew';

  // Determinar empleado inicial
  const initialEmpId = useMemo(() => {
    if (preselectedEmployee?.id) return preselectedEmployee.id;
    if (contratoAnterior?.colaboradorId) return contratoAnterior.colaboradorId;
    if (contratoToEdit?.colaboradorId) return contratoToEdit.colaboradorId;
    return '';
  }, [preselectedEmployee, contratoAnterior, contratoToEdit]);

  const [selectedEmpId, setSelectedEmpId] = useState(initialEmpId);

  const selectedEmployee = useMemo(() => {
    return employees.find(e => e.id === selectedEmpId) || null;
  }, [employees, selectedEmpId]);

  // Form State — cargo siempre mantiene por defecto "Guardia de Seguridad"
  const [formData, setFormData] = useState({
    sucursalId: '0',
    tipo: 'Plazo Fijo',
    fechaInicio: new Date().toISOString().split('T')[0],
    fechaTermino: '',
    cargo: DEFAULT_CARGO,
    jornada: '45 horas semanales',
    estado: 'vigente' as EstadoContrato,
    estadoDocumental: 'no_adjunto' as EstadoDocumental,
    documentoId: '',
    googleDriveUrl: '',
    origenRegistro: 'manual_aspro' as OrigenRegistroContrato,
    observacionesDocumento: '',
    observacionesConciliacion: '',
    notaDesvinculacion: '',
    fechaDesvinculacion: new Date().toISOString().split('T')[0],
    fechaFirmaReal: '',
    permiteMultisucursal: false
  });

  // Inicialización de valores según modo
  useEffect(() => {
    const todayStr = new Date().toISOString().split('T')[0];

    if (mode === 'edit' && contratoToEdit) {
      setSelectedEmpId(contratoToEdit.colaboradorId);
      setRegularizationAction(
        contratoToEdit.estado === 'desvinculado' || contratoToEdit.estado === 'finiquitado'
          ? 'desvinculado'
          : 'vigente'
      );
      setFormData({
        sucursalId: contratoToEdit.sucursalId || '0',
        tipo: contratoToEdit.tipo || 'Plazo Fijo',
        fechaInicio: contratoToEdit.fechaInicio || '',
        fechaTermino: isOpenEndedContractType(contratoToEdit.tipo) ? '' : (contratoToEdit.fechaTermino || ''),
        cargo: contratoToEdit.cargo || DEFAULT_CARGO,
        jornada: contratoToEdit.jornada || '45 horas semanales',
        estado: contratoToEdit.estado || 'vigente',
        estadoDocumental:
          contratoToEdit.estadoDocumental || (contratoToEdit.documentoId ? 'firmado_digital' : 'no_adjunto'),
        documentoId: contratoToEdit.documentoId || '',
        googleDriveUrl: contratoToEdit.googleDriveUrl || '',
        origenRegistro: contratoToEdit.origenRegistro || 'manual_aspro',
        observacionesDocumento: contratoToEdit.observacionesDocumento || '',
        observacionesConciliacion: contratoToEdit.observacionesConciliacion || '',
        notaDesvinculacion: contratoToEdit.notaDesvinculacion || '',
        fechaDesvinculacion: contratoToEdit.fechaDesvinculacion || contratoToEdit.fechaTermino || todayStr,
        fechaFirmaReal: contratoToEdit.fechaFirmaReal || '',
        permiteMultisucursal: !!contratoToEdit.permiteMultisucursal
      });
    } else if (preselectedEmployee || contratoAnterior) {
      const empId = preselectedEmployee?.id || contratoAnterior?.colaboradorId || '';
      setSelectedEmpId(empId);

      const resolvedSite =
        (contratoAnterior?.sucursalId && contratoAnterior.sucursalId !== '0'
          ? String(contratoAnterior.sucursalId)
          : preselectedEmployee?.currentSiteId
          ? String(preselectedEmployee.currentSiteId)
          : '0');

      const resolvedStart =
        contratoAnterior?.fechaInicio ||
        preselectedEmployee?.fechaInicioContrato?.split('T')[0] ||
        todayStr;

      const resolvedEnd =
        contratoAnterior?.fechaTermino ||
        preselectedEmployee?.fechaTerminoContrato?.split('T')[0] ||
        '';

      const resolvedTipo = normalizeContractType(
        contratoAnterior?.tipo || preselectedEmployee?.tipoContrato
      );

      const isAlreadyDesvinculado =
        mode !== 'renew' &&
        (contratoAnterior?.estado === 'desvinculado' ||
          contratoAnterior?.estado === 'finiquitado' ||
          (!contratoAnterior &&
            preselectedEmployee?.estadoOperativo === 'inactivo' &&
            Boolean(preselectedEmployee?.notaDesvinculacion)));

      setRegularizationAction(isAlreadyDesvinculado ? 'desvinculado' : 'vigente');

      setFormData({
        sucursalId: resolvedSite,
        tipo: resolvedTipo,
        fechaInicio: resolvedStart,
        fechaTermino: isOpenEndedContractType(resolvedTipo) ? '' : resolvedEnd,
        cargo: DEFAULT_CARGO,
        jornada: contratoAnterior?.jornada || '45 horas semanales',
        estado: isAlreadyDesvinculado ? 'desvinculado' : 'vigente',
        estadoDocumental: 'no_adjunto',
        documentoId: '',
        googleDriveUrl: '',
        origenRegistro: 'manual_aspro',
        observacionesDocumento: '',
        observacionesConciliacion: '',
        notaDesvinculacion:
          contratoAnterior?.notaDesvinculacion || preselectedEmployee?.notaDesvinculacion || '',
        fechaDesvinculacion:
          contratoAnterior?.fechaDesvinculacion ||
          preselectedEmployee?.fechaDesvinculacion ||
          resolvedEnd ||
          todayStr,
        fechaFirmaReal: '',
        permiteMultisucursal: !!contratoAnterior?.permiteMultisucursal
      });
    } else {
      setSelectedEmpId('');
      setRegularizationAction('vigente');
      setFormData({
        sucursalId: '0',
        tipo: 'Plazo Fijo',
        fechaInicio: todayStr,
        fechaTermino: '',
        cargo: DEFAULT_CARGO,
        jornada: '45 horas semanales',
        estado: 'vigente',
        estadoDocumental: 'no_adjunto',
        documentoId: '',
        googleDriveUrl: '',
        origenRegistro: 'manual_aspro',
        observacionesDocumento: '',
        observacionesConciliacion: '',
        notaDesvinculacion: '',
        fechaDesvinculacion: todayStr,
        fechaFirmaReal: '',
        permiteMultisucursal: false
      });
    }
  }, [mode, contratoToEdit, contratoAnterior, preselectedEmployee]);

  // Al seleccionar un trabajador desde el buscador (cuando se abre desde el botón superior), precargar su sucursal y fechas si existen
  const handleSelectEmployee = (empId: string) => {
    setSelectedEmpId(empId);
    const emp = employees.find(e => e.id === empId);
    if (!emp) return;

    const todayStr = new Date().toISOString().split('T')[0];
    const existingContracts = sortContractsByPriority(
      (contratos || []).filter(c => c.colaboradorId === empId && c.estado !== 'anulado'),
      todayStr
    );
    const latestContract = existingContracts[0] || null;

    const resolvedTipo = normalizeContractType(latestContract?.tipo || emp.tipoContrato || formData.tipo);
    const resolvedEnd =
      latestContract?.fechaTermino || emp.fechaTerminoContrato?.split('T')[0] || '';
    const isAlreadyDesv =
      latestContract?.estado === 'desvinculado' || latestContract?.estado === 'finiquitado';

    setRegularizationAction(isAlreadyDesv ? 'desvinculado' : 'vigente');

    setFormData(prev => ({
      ...prev,
      sucursalId:
        latestContract?.sucursalId && latestContract.sucursalId !== '0'
          ? String(latestContract.sucursalId)
          : emp.currentSiteId
          ? String(emp.currentSiteId)
          : prev.sucursalId || '0',
      tipo: resolvedTipo,
      fechaInicio:
        latestContract?.fechaInicio ||
        emp.fechaInicioContrato?.split('T')[0] ||
        prev.fechaInicio,
      fechaTermino: isOpenEndedContractType(resolvedTipo)
        ? ''
        : resolvedEnd || prev.fechaTermino,
      cargo: DEFAULT_CARGO,
      notaDesvinculacion: latestContract?.notaDesvinculacion || emp.notaDesvinculacion || '',
      fechaDesvinculacion:
        latestContract?.fechaDesvinculacion ||
        emp.fechaDesvinculacion ||
        resolvedEnd ||
        todayStr
    }));
  };

  // Contrato de referencia del trabajador seleccionado (para mostrar resumen al desvincular)
  const targetReferenceContract = useMemo(() => {
    if (contratoAnterior && contratoAnterior.colaboradorId === selectedEmpId) {
      return contratoAnterior;
    }
    if (!selectedEmpId) return null;
    const empContracts = sortContractsByPriority(
      (contratos || []).filter(c => c.colaboradorId === selectedEmpId && c.estado !== 'anulado')
    );
    return empContracts[0] || null;
  }, [contratoAnterior, contratos, selectedEmpId]);

  // Contrato principal activo (Indefinido / Obra y Faena / Plazo Fijo) para informar coexistencia cuando se registra un Part-Time
  const activePrimaryContract = useMemo(() => {
    if (!selectedEmpId) return null;
    const todayStr = new Date().toISOString().split('T')[0];
    const candidates = sortContractsByPriority(
      (contratos || []).filter(
        c =>
          c.colaboradorId === selectedEmpId &&
          !isPartTimeContractType(c.tipo) &&
          ((c.estado === 'vigente' && (!c.fechaTermino || c.fechaTermino >= todayStr)) ||
            c.estado === 'pendiente_firma')
      ),
      todayStr
    );
    return candidates[0] || null;
  }, [contratos, selectedEmpId]);

  // Filtrado de trabajadores para el selector rápido
  const filteredEmployees = useMemo(() => {
    const term = normalizeText(workerSearch);
    const base = employees;
    if (!term) return base;
    return base.filter(emp => {
      const fullName = normalizeText(
        `${emp.firstName || ''} ${emp.lastNamePaterno || ''} ${emp.lastNameMaterno || ''}`
      );
      const rut = normalizeText(emp.rut || '');
      return fullName.includes(term) || rut.includes(term);
    });
  }, [employees, workerSearch]);

  // Filtrado de sucursales por texto
  const filteredSites = useMemo(() => {
    const activeSites = sites.filter(s => s.active);
    const term = normalizeText(siteSearch);
    if (!term) return activeSites;
    return activeSites.filter(s => normalizeText(s.name || '').includes(term));
  }, [sites, siteSearch]);

  // Documentos digitales disponibles para el trabajador seleccionado (solo usado en modo edit / link_doc)
  const workerDigitalDocs = useMemo(() => {
    if (!selectedEmpId) return [];
    return digitalDocuments.filter(d => d.assignedTo === selectedEmpId);
  }, [digitalDocuments, selectedEmpId]);

  if (!isOpen) return null;

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value, type } = e.target;
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else if (name === 'tipo') {
      // Obra y Faena / Indefinido: sin fecha de término (se limpia cualquier fecha previa)
      setFormData(prev => ({
        ...prev,
        tipo: value,
        fechaTermino: isOpenEndedContractType(value) ? '' : prev.fechaTermino
      }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleDocumentSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const docId = e.target.value;
    if (!docId) {
      setFormData(prev => ({
        ...prev,
        documentoId: '',
        estadoDocumental: 'no_adjunto'
      }));
      return;
    }

    const docObj = workerDigitalDocs.find(d => d.id === docId);
    setFormData(prev => ({
      ...prev,
      documentoId: docId,
      estadoDocumental: docObj?.status === 'signed' ? 'firmado_digital' : 'pendiente_firma',
      googleDriveUrl: docObj?.signedUrl || docObj?.originalUrl || prev.googleDriveUrl
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedEmpId) {
      setError('Debes seleccionar el colaborador a regularizar.');
      return;
    }

    const isDesvinculacionSubmit = isRegularizationMode && regularizationAction === 'desvinculado';

    if (!isDesvinculacionSubmit) {
      if (!formData.fechaInicio) {
        setError('La fecha de inicio del contrato es obligatoria.');
        return;
      }

      const sinFechaTermino = isOpenEndedContractType(formData.tipo);
      if (!sinFechaTermino && !formData.fechaTermino) {
        setError('Debes indicar la fecha de término del contrato para visualizar su vencimiento en el dashboard.');
        return;
      }

      if (formData.fechaTermino && formData.fechaInicio > formData.fechaTermino) {
        setError('La fecha de inicio no puede ser posterior a la fecha de término.');
        return;
      }
    }

    setLoading(true);

    try {
      const actorId = currentUser?.uid || 'admin_user';
      const cargoFinal = formData.cargo?.trim() || DEFAULT_CARGO;

      if (isDesvinculacionSubmit) {
        const notaLimpia = formData.notaDesvinculacion.trim();
        const fechaDesv =
          formData.fechaDesvinculacion ||
          formData.fechaTermino ||
          new Date().toISOString().split('T')[0];

        const empContracts = (contratos || []).filter(
          c => c.colaboradorId === selectedEmpId && c.estado !== 'anulado'
        );

        const contractsToClose = new Map<string, Contrato>();
        empContracts.forEach(c => {
          if (c.estado === 'vigente' || c.estado === 'pendiente_firma') {
            contractsToClose.set(c.id, c);
          }
        });

        if (
          contratoAnterior &&
          contratoAnterior.colaboradorId === selectedEmpId &&
          contratoAnterior.estado !== 'anulado' &&
          contratoAnterior.estado !== 'renovado'
        ) {
          contractsToClose.set(contratoAnterior.id, contratoAnterior);
        } else if (contractsToClose.size === 0 && empContracts.length > 0) {
          const latest = empContracts.find(c => c.estado !== 'renovado') || empContracts[0];
          if (latest) contractsToClose.set(latest.id, latest);
        }

        let targetContractId = '';
        if (contractsToClose.size > 0) {
          for (const c of contractsToClose.values()) {
            await updateContrato(c.id, {
              estado: 'desvinculado' as EstadoContrato,
              notaDesvinculacion: notaLimpia,
              fechaDesvinculacion: fechaDesv
            });
            if (!targetContractId) targetContractId = c.id;
          }
        } else {
          const fallbackStart =
            selectedEmployee?.fechaInicioContrato?.split('T')[0] ||
            formData.fechaInicio ||
            fechaDesv;
          targetContractId = await createContrato({
            colaboradorId: selectedEmpId,
            sucursalId:
              formData.sucursalId && formData.sucursalId !== '0'
                ? formData.sucursalId
                : selectedEmployee?.currentSiteId
                ? String(selectedEmployee.currentSiteId)
                : '0',
            tipo: formData.tipo || selectedEmployee?.tipoContrato || 'Plazo Fijo',
            fechaInicio: fallbackStart <= fechaDesv ? fallbackStart : fechaDesv,
            fechaTermino: fechaDesv,
            cargo: cargoFinal || selectedEmployee?.cargo || DEFAULT_CARGO,
            jornada: '45 horas semanales',
            estado: 'desvinculado' as EstadoContrato,
            estadoDocumental: 'no_adjunto' as EstadoDocumental,
            origenRegistro: 'manual_aspro' as OrigenRegistroContrato,
            permiteMultisucursal: false,
            notaDesvinculacion: notaLimpia,
            fechaDesvinculacion: fechaDesv,
            creadoEn: new Date().toISOString(),
            creadoPor: actorId
          });
        }

        if (selectedEmployee) {
          try {
            await updateEmployee(selectedEmpId, {
              estadoOperativo: 'inactivo',
              isActive: false,
              notaDesvinculacion: notaLimpia,
              fechaDesvinculacion: fechaDesv
            });
          } catch (syncErr) {
            console.warn(
              '[ContractManagementModal] Advertencia sincronizando estado inactivo en Colaboradores:',
              syncErr
            );
          }
        }

        showNotification('Colaborador marcado como desvinculado (sin alertas contractuales)', 'success');
        if (onSuccess) onSuccess(targetContractId);
        onClose();
        return;
      }

      if (mode === 'edit' && contratoToEdit) {
        const editPayload: any = {
          sucursalId: formData.sucursalId || '0',
          tipo: formData.tipo,
          fechaInicio: formData.fechaInicio,
          cargo: cargoFinal,
          jornada: formData.jornada?.trim() || '45 horas semanales',
          estado: formData.estado,
          estadoDocumental: formData.estadoDocumental,
          permiteMultisucursal: !!formData.permiteMultisucursal
        };

        if (formData.fechaTermino) {
          editPayload.fechaTermino = formData.fechaTermino;
        } else {
          editPayload.fechaTermino = deleteField();
        }

        if (formData.documentoId) {
          editPayload.documentoId = formData.documentoId;
        } else {
          editPayload.documentoId = deleteField();
        }

        if (formData.googleDriveUrl) {
          editPayload.googleDriveUrl = formData.googleDriveUrl;
        } else {
          editPayload.googleDriveUrl = deleteField();
        }

        if (formData.origenRegistro) {
          editPayload.origenRegistro = formData.origenRegistro;
        }

        if (formData.observacionesDocumento && formData.observacionesDocumento.trim()) {
          editPayload.observacionesDocumento = formData.observacionesDocumento.trim();
        } else {
          editPayload.observacionesDocumento = deleteField();
        }

        if (formData.observacionesConciliacion && formData.observacionesConciliacion.trim()) {
          editPayload.observacionesConciliacion = formData.observacionesConciliacion.trim();
        } else {
          editPayload.observacionesConciliacion = deleteField();
        }

        if (formData.fechaFirmaReal) {
          editPayload.fechaFirmaReal = formData.fechaFirmaReal;
        } else {
          editPayload.fechaFirmaReal = deleteField();
        }

        if (
          formData.estado === 'desvinculado' ||
          formData.estado === 'finiquitado' ||
          formData.notaDesvinculacion.trim()
        ) {
          editPayload.notaDesvinculacion = formData.notaDesvinculacion.trim();
          editPayload.fechaDesvinculacion =
            formData.fechaDesvinculacion ||
            formData.fechaTermino ||
            new Date().toISOString().split('T')[0];
        }

        await updateContrato(contratoToEdit.id, editPayload);

        if ((formData.estado === 'desvinculado' || formData.estado === 'finiquitado') && selectedEmployee) {
          try {
            await updateEmployee(selectedEmployee.id, {
              estadoOperativo: 'inactivo',
              isActive: false,
              notaDesvinculacion: formData.notaDesvinculacion.trim(),
              fechaDesvinculacion: editPayload.fechaDesvinculacion
            });
          } catch (syncErr) {
            console.warn('[ContractManagementModal] Advertencia sincronizando Colaboradores:', syncErr);
          }
        }

        showNotification('Contrato actualizado exitosamente', 'success');
        if (onSuccess) onSuccess(contratoToEdit.id);
      } else if (mode === 'link_doc' && contratoToEdit) {
        await linkDocumentToContract(
          contratoToEdit.id,
          formData.documentoId,
          formData.estadoDocumental,
          formData.observacionesDocumento?.trim() || undefined
        );
        showNotification('Documento vinculado exitosamente', 'success');
        if (onSuccess) onSuccess(contratoToEdit.id);
      } else {
        // MODO REGULARIZAR (rápido, sin exigir documento digital)
        const incomingIsPartTime = isPartTimeContractType(formData.tipo);
        const matchingSameDates = (contratos || []).find(
          c =>
            c.colaboradorId === selectedEmpId &&
            c.fechaInicio === formData.fechaInicio &&
            (c.fechaTermino || '') === (formData.fechaTermino || '') &&
            c.estado !== 'anulado' &&
            isPartTimeContractType(c.tipo) === incomingIsPartTime &&
            (!incomingIsPartTime || String(c.sucursalId || '0') === String(formData.sucursalId || '0'))
        );

        if (matchingSameDates) {
          const updateExistingPayload: any = {
            sucursalId: formData.sucursalId || '0',
            tipo: formData.tipo,
            fechaInicio: formData.fechaInicio,
            cargo: cargoFinal,
            estado: 'vigente' as EstadoContrato,
            notaDesvinculacion: '',
            fechaDesvinculacion: ''
          };
          if (formData.fechaTermino) {
            updateExistingPayload.fechaTermino = formData.fechaTermino;
          } else {
            updateExistingPayload.fechaTermino = deleteField();
          }
          await updateContrato(matchingSameDates.id, updateExistingPayload);
          showNotification('Contrato regularizado exitosamente', 'success');
          if (onSuccess) onSuccess(matchingSameDates.id);
        } else {
          // Buscar si existe un contrato activo que deba transicionarse a 'renovado'
          // (Un Part-Time NUNCA reemplaza un Indefinido, Obra y Faena ni Plazo Fijo vigente)
          const incomingMeta = { tipo: formData.tipo, sucursalId: formData.sucursalId || '0' };
          const prevVigente =
            (contratoAnterior &&
            contratoAnterior.colaboradorId === selectedEmpId &&
            shouldSupersedeContract(contratoAnterior, incomingMeta)
              ? contratoAnterior
              : null) ||
            (contratos || []).find(
              c => c.colaboradorId === selectedEmpId && shouldSupersedeContract(c, incomingMeta)
            ) ||
            null;

          const basePayload: any = {
            colaboradorId: selectedEmpId,
            sucursalId: formData.sucursalId || '0',
            tipo: formData.tipo,
            fechaInicio: formData.fechaInicio,
            cargo: cargoFinal,
            jornada: '45 horas semanales',
            estado: 'vigente' as EstadoContrato,
            estadoDocumental: 'no_adjunto' as EstadoDocumental,
            origenRegistro: 'manual_aspro' as OrigenRegistroContrato,
            permiteMultisucursal: false,
            creadoEn: new Date().toISOString(),
            creadoPor: actorId
          };

          if (formData.fechaTermino) {
            basePayload.fechaTermino = formData.fechaTermino;
          }

          let newId: string;
          if (prevVigente) {
            newId = await renewContrato(prevVigente.id, basePayload);
          } else {
            newId = await createContrato(basePayload);
          }

          showNotification('Contrato regularizado exitosamente', 'success');
          if (onSuccess) onSuccess(newId);
        }
      }

      onClose();
    } catch (err: any) {
      console.error('Error saving contract:', err);
      setError(err.message || 'Error al regularizar el contrato.');
    } finally {
      setLoading(false);
    }
  };

  const getTitle = () => {
    switch (mode) {
      case 'edit':
        return 'Editar Registro Contractual';
      case 'link_doc':
        return 'Vincular Documento a Contrato';
      default:
        return 'Regularizar Contrato';
    }
  };

  const getSubtitle = () => {
    if (selectedEmployee) {
      return `${selectedEmployee.firstName} ${selectedEmployee.lastNamePaterno} • ${selectedEmployee.rut}`;
    }
    return 'Registro rápido de fechas vigentes, sucursal y cargo';
  };

  return (
    <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
      <div className="bg-white border border-slate-100 rounded-3xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header limpio estilo ASPRO */}
        <div className="bg-white border-b border-slate-100 px-6 py-5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white shadow-lg shadow-blue-200 flex items-center justify-center shrink-0">
              {isRegularizationMode ? <CalendarClock size={20} /> : <FileText size={20} />}
            </div>
            <div>
              <h2 className="text-base md:text-lg font-black text-slate-900 tracking-tight uppercase">
                {getTitle()}
              </h2>
              <p className="text-xs text-slate-400 font-medium">{getSubtitle()}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 transition-colors p-2 rounded-xl hover:bg-slate-100"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-700">
              <AlertCircle className="text-red-500 shrink-0 mt-0.5" size={16} />
              <span>{error}</span>
            </div>
          )}

          <form id="contract-form" onSubmit={handleSubmit} className="space-y-4">
            {/* Ficha del Colaborador si viene preseleccionado desde la fila */}
            {preselectedEmployee ? (
              <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-2xl flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-600/10 text-blue-600 flex items-center justify-center font-black text-xs">
                    <User size={16} />
                  </div>
                  <div>
                    <p className="text-xs font-black text-slate-900">
                      {preselectedEmployee.firstName} {preselectedEmployee.lastNamePaterno}{' '}
                      {preselectedEmployee.lastNameMaterno || ''}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      RUT: {preselectedEmployee.rut || '---'}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-white border border-blue-200 text-[10px] font-black text-blue-700 uppercase tracking-wider">
                  Regularización Rápida
                </span>
              </div>
            ) : (
              mode !== 'edit' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Colaborador <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Search
                      size={14}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="text"
                      value={workerSearch}
                      onChange={e => setWorkerSearch(e.target.value)}
                      placeholder="Buscar colaborador por nombre o RUT..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3.5 py-2 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none mb-1.5"
                    />
                  </div>
                  <select
                    value={selectedEmpId}
                    onChange={e => handleSelectEmployee(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                    required
                  >
                    <option value="">-- Seleccionar Trabajador ({filteredEmployees.length}) --</option>
                    {filteredEmployees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.firstName} {emp.lastNamePaterno} {emp.lastNameMaterno || ''} ({emp.rut})
                      </option>
                    ))}
                  </select>
                </div>
              )
            )}

            {/* Selector de acción en modo Regularizar: Contrato Vigente vs Desvinculado */}
            {isRegularizationMode && (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Situación a Regularizar
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRegularizationAction('vigente');
                      setError(null);
                    }}
                    className={`p-3 rounded-2xl border-2 text-left transition flex items-start gap-2.5 ${
                      regularizationAction === 'vigente'
                        ? 'border-blue-500 bg-blue-50/70 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div
                      className={`p-1.5 rounded-xl shrink-0 ${
                        regularizationAction === 'vigente'
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <CalendarClock size={15} />
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-black uppercase tracking-wide ${
                          regularizationAction === 'vigente' ? 'text-blue-900' : 'text-slate-700'
                        }`}
                      >
                        Contrato Vigente
                      </p>
                      <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                        Regularizar fechas vigentes y sucursal
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRegularizationAction('desvinculado');
                      setError(null);
                    }}
                    className={`p-3 rounded-2xl border-2 text-left transition flex items-start gap-2.5 ${
                      regularizationAction === 'desvinculado'
                        ? 'border-slate-700 bg-slate-100/90 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div
                      className={`p-1.5 rounded-xl shrink-0 ${
                        regularizationAction === 'desvinculado'
                          ? 'bg-slate-800 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <UserX size={15} />
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-black uppercase tracking-wide ${
                          regularizationAction === 'desvinculado' ? 'text-slate-900' : 'text-slate-700'
                        }`}
                      >
                        Desvinculado
                      </p>
                      <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                        No trabaja actualmente · Sin alertas
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Panel específico cuando se elige Desvinculado */}
            {isRegularizationMode && regularizationAction === 'desvinculado' ? (
              <div className="space-y-4 pt-1">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed flex items-start gap-2.5">
                  <UserX size={16} className="text-slate-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-slate-800">
                      Cierre contractual sin alertas de renovación
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      El trabajador quedará marcado como <strong>Desvinculado</strong> (estado operativo{' '}
                      <strong>Inactivo</strong>) y dejará de aparecer como alerta de vencimiento o renovación crítica.
                    </p>
                  </div>
                </div>

                {targetReferenceContract && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-3 text-[11px]">
                    <div className="text-slate-600">
                      <span className="font-bold text-slate-800">Contrato a cerrar: </span>
                      <span>{targetReferenceContract.tipo}</span>
                      <span>
                        {' '}
                        · {formatDateDDMMYYYY(targetReferenceContract.fechaInicio)} al{' '}
                        {targetReferenceContract.fechaTermino
                          ? formatDateDDMMYYYY(targetReferenceContract.fechaTermino)
                          : 'Sin fecha de término'}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-bold uppercase text-[10px] shrink-0">
                      {targetReferenceContract.estado.replace('_', ' ')}
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                    <Calendar size={13} className="text-slate-500" />
                    Fecha de Término / Desvinculación (Opcional)
                  </label>
                  <input
                    type="date"
                    name="fechaDesvinculacion"
                    value={formData.fechaDesvinculacion}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:border-slate-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                    <StickyNote size={13} className="text-slate-500" />
                    Nota / Motivo de Desvinculación
                  </label>
                  <textarea
                    name="notaDesvinculacion"
                    value={formData.notaDesvinculacion}
                    onChange={handleChange}
                    rows={3}
                    placeholder="Ej: Término de plazo fijo sin renovación, renuncia voluntaria, finiquito firmado..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-800 focus:border-slate-500 focus:bg-white focus:outline-none resize-none"
                    autoFocus
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Esta nota quedará visible en el Panel RRHH y en el historial contractual del trabajador.
                  </p>
                </div>
              </div>
            ) : (
              <>
            {/* Sucursal / Instalación con buscador rápido */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1">
                <Building size={13} className="text-blue-600" />
                Sucursal / Instalación <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Search
                  size={13}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={siteSearch}
                  onChange={e => {
                    const val = e.target.value;
                    setSiteSearch(val);
                    const term = normalizeText(val);
                    if (term) {
                      const firstMatch = sites
                        .filter(s => s.active)
                        .find(s => normalizeText(s.name || '').includes(term));
                      if (firstMatch) {
                        setFormData(prev => ({ ...prev, sucursalId: String(firstMatch.id) }));
                      }
                    }
                  }}
                  placeholder="Filtrar sucursal escribiendo el nombre (ej. demo, banco)..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3.5 py-2 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>
              <select
                name="sucursalId"
                value={formData.sucursalId}
                onChange={handleChange}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                required
              >
                <option value="0">Contrato General / Multisitio (Sin sucursal exclusiva)</option>
                {filteredSites.map(site => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Fechas de Vigencia del Contrato */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Fecha Inicio */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Calendar size={13} className="text-blue-600" />
                  Fecha de Inicio <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  name="fechaInicio"
                  value={formData.fechaInicio}
                  onChange={handleChange}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                  required
                />
              </div>

              {/* Fecha Término */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Calendar size={13} className="text-blue-600" />
                  Fecha de Término
                  {!isOpenEndedContractType(formData.tipo) && (
                    <span className="text-red-500 font-bold">*</span>
                  )}
                </label>
                {isOpenEndedContractType(formData.tipo) ? (
                  <div className="w-full rounded-xl border border-dashed border-slate-200 bg-slate-100 px-3.5 py-2.5 text-xs font-semibold text-slate-500">
                    Sin fecha de término
                  </div>
                ) : (
                  <input
                    type="date"
                    name="fechaTermino"
                    value={formData.fechaTermino}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                    required
                  />
                )}
              </div>
            </div>

            {/* Tipo de Contrato y Cargo (por defecto siempre "Guardia de Seguridad") */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Modalidad / Tipo
                </label>
                <select
                  name="tipo"
                  value={formData.tipo}
                  onChange={handleChange}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                  required
                >
                  <option value="Plazo Fijo">Plazo Fijo</option>
                  <option value="Part-Time">Part-Time</option>
                  <option value="Obra y Faena">Obra y Faena</option>
                  <option value="Indefinido">Indefinido</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Briefcase size={13} className="text-blue-600" />
                  Cargo
                </label>
                <input
                  type="text"
                  name="cargo"
                  value={formData.cargo}
                  onChange={handleChange}
                  placeholder="Guardia de Seguridad"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {isRegularizationMode &&
              isPartTimeContractType(formData.tipo) &&
              activePrimaryContract && (
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-[11px] text-blue-900 leading-relaxed">
                  <p className="font-bold">
                    Contrato Part-Time en paralelo (se conserva contrato principal)
                  </p>
                  <p className="text-blue-800 mt-0.5">
                    El trabajador mantiene vigente su contrato principal{' '}
                    <strong>{activePrimaryContract.tipo}</strong>
                    {(() => {
                      const mainSite = sites.find(
                        s => String(s.id) === String(activePrimaryContract.sucursalId)
                      );
                      return mainSite ? ` en ${mainSite.name}` : '';
                    })()}
                    . Su sucursal principal, liquidaciones y documentación no serán modificadas.
                  </p>
                </div>
              )}

            {/* Campos adicionales solo cuando se edita un contrato desde la ficha detallada */}
            {(mode === 'edit' || mode === 'link_doc') && (
              <div className="pt-3 border-t border-slate-200 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <Clock size={13} className="text-slate-400" />
                      Jornada / Horario
                    </label>
                    <input
                      type="text"
                      name="jornada"
                      value={formData.jornada}
                      onChange={handleChange}
                      placeholder="45 horas semanales"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Estado Contractual
                    </label>
                    <select
                      name="estado"
                      value={formData.estado}
                      onChange={handleChange}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
                    >
                      <option value="vigente">Vigente</option>
                      <option value="pendiente_firma">Pendiente de Firma</option>
                      <option value="borrador">Borrador / Datos Incompletos</option>
                      <option value="vencido">Vencido (Histórico)</option>
                      <option value="finiquitado">Finiquitado (Sin alertas)</option>
                      <option value="desvinculado">Desvinculado (Sin alertas)</option>
                    </select>
                  </div>
                </div>

                {(formData.estado === 'desvinculado' ||
                  formData.estado === 'finiquitado' ||
                  Boolean(formData.notaDesvinculacion)) && (
                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                        <Calendar size={13} className="text-slate-500" />
                        Fecha de Término / Desvinculación
                      </label>
                      <input
                        type="date"
                        name="fechaDesvinculacion"
                        value={formData.fechaDesvinculacion}
                        onChange={handleChange}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1">
                        <StickyNote size={13} className="text-slate-500" />
                        Nota / Motivo de Desvinculación
                      </label>
                      <textarea
                        name="notaDesvinculacion"
                        value={formData.notaDesvinculacion}
                        onChange={handleChange}
                        rows={2}
                        placeholder="Ej: Renuncia voluntaria, término de contrato sin renovación..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none resize-none"
                      />
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-200">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Link2 size={14} className="text-blue-600" />
                    Respaldo Documental (Opcional)
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Vincular Documento Digital
                      </label>
                      <select
                        value={formData.documentoId}
                        onChange={handleDocumentSelect}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
                      >
                        <option value="">-- Sin documento digital vinculado --</option>
                        {workerDigitalDocs.map(doc => (
                          <option key={doc.id} value={doc.id}>
                            {doc.title} ({doc.status === 'signed' ? 'Firmado' : 'Pendiente'}) -{' '}
                            {formatDateDDMMYYYY(doc.createdAt)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Estado Documental
                      </label>
                      <select
                        name="estadoDocumental"
                        value={formData.estadoDocumental}
                        onChange={handleChange}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
                      >
                        <option value="no_adjunto">Físico / Sin digitalizar</option>
                        <option value="firmado_digital">Firmado Digitalmente (ASPRO)</option>
                        <option value="firmado_externo">Firmado Externamente (Papel)</option>
                        <option value="generado_drive">Generado en Google Drive</option>
                        <option value="pendiente_firma">Pendiente de Firma</option>
                        <option value="archivado_externo">Archivado en Expediente Físico</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            )}
              </>
            )}
          </form>
        </div>

        {/* Footer */}
        <div className="bg-white px-6 py-4 border-t border-slate-100 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:text-slate-800 rounded-xl hover:bg-slate-50 transition"
          >
            Cancelar
          </button>
          <button
            form="contract-form"
            type="submit"
            disabled={loading}
            className={`px-6 py-2.5 active:scale-95 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-md transition disabled:opacity-50 ${
              isRegularizationMode && regularizationAction === 'desvinculado'
                ? 'bg-slate-800 hover:bg-slate-900 shadow-slate-200'
                : 'bg-blue-600 hover:bg-blue-700 shadow-blue-200'
            }`}
          >
            {loading ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Guardando...
              </>
            ) : isRegularizationMode && regularizationAction === 'desvinculado' ? (
              <>
                <UserX size={16} />
                Marcar como Desvinculado
              </>
            ) : (
              <>
                <CheckCircle2 size={16} />
                {mode === 'edit' ? 'Guardar Cambios' : 'Regularizar'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
