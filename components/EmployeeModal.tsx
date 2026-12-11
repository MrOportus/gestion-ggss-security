
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Employee, Document } from '../types';
import { useAppStore } from '../store/useAppStore';
import { 
  X, FileText, Edit2, Save, MapPin, User, Shield, Briefcase, Heart, 
  AlertCircle, Trash2, AlertTriangle, Download, Plus, RefreshCw, 
  FileCheck, ExternalLink, ShieldCheck, Link2, Calendar, Clock,
  ChevronDown, Check
} from 'lucide-react';
import { normalizeText } from '../lib/textUtils';
import { normalizeRut } from '../lib/rutUtils';
import GeneratePasswordButton from './GeneratePasswordButton';
import { ContractManagementModal } from './ContractManagementModal';
import { ContractEmissionModalV2 } from './ContractEmissionModalV2';
import { Contrato } from '../types/phase1';
import { resolveEmployeeOperationalStatus, evaluateContractBadge, formatDateDDMMYYYY, sortContractsByPriority } from '../lib/phase3/contratosService';

interface EmployeeModalProps {
  employee: Employee;
  onClose: () => void;
}

interface SelectOption {
  val: string | number;
  label: string;
}

const SearchableOptionSelect: React.FC<{
  name: string;
  value: any;
  options: SelectOption[];
  placeholder?: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
}> = ({ name, value, options, placeholder = 'Buscar sucursal...', onChange }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedOption = useMemo(
    () => options.find((o) => String(o.val) === String(value ?? '')),
    [options, value]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const filteredOptions = useMemo(() => {
    if (!isTyping || !query.trim()) return options;
    const normQuery = normalizeText(query.trim());
    return options.filter((opt) => normalizeText(opt.label).includes(normQuery));
  }, [options, isTyping, query]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setIsTyping(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (highlightedIndex >= filteredOptions.length) {
      setHighlightedIndex(0);
    }
  }, [filteredOptions.length, highlightedIndex]);

  const handleSelect = (opt: SelectOption) => {
    onChange({ target: { name, value: opt.val } } as any);
    setIsOpen(false);
    setIsTyping(false);
    setQuery('');
  };

  const handleOpenAll = () => {
    setIsOpen(true);
    setIsTyping(false);
    setQuery('');
    const currentIdx = options.findIndex((o) => String(o.val) === String(value ?? ''));
    setHighlightedIndex(currentIdx >= 0 ? currentIdx : 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      handleOpenAll();
      return;
    }
    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (filteredOptions.length > 0 ? (prev + 1) % filteredOptions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length > 0 ? (prev - 1 + filteredOptions.length) % filteredOptions.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[highlightedIndex];
      if (target) handleSelect(target);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setIsTyping(false);
      setQuery('');
    }
  };

  const inputValue = isTyping ? query : (selectedOption?.label || '');

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          name={name}
          autoComplete="off"
          placeholder={placeholder}
          value={inputValue}
          onFocus={(e) => {
            handleOpenAll();
            e.currentTarget.select();
          }}
          onClick={() => {
            if (!isOpen) handleOpenAll();
          }}
          onChange={(e) => {
            setIsOpen(true);
            setIsTyping(true);
            setQuery(e.target.value);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          className="w-full bg-blue-50/50 border-b-2 border-blue-200 p-1.5 pr-12 text-sm font-medium focus:border-blue-500 outline-none transition-colors"
        />
        <div className="absolute right-1 flex items-center gap-0.5">
          {isOpen && inputValue && (
            <button
              type="button"
              tabIndex={-1}
              title="Limpiar búsqueda"
              onMouseDown={(e) => {
                e.preventDefault();
                setIsOpen(true);
                setIsTyping(true);
                setQuery('');
                setHighlightedIndex(0);
                inputRef.current?.focus();
              }}
              className="p-1 text-slate-400 hover:text-slate-600 rounded"
            >
              <X size={13} />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Mostrar opciones"
            onMouseDown={(e) => {
              e.preventDefault();
              if (isOpen) {
                setIsOpen(false);
                setIsTyping(false);
                setQuery('');
              } else {
                handleOpenAll();
                inputRef.current?.focus();
              }
            }}
            className="p-1 text-slate-400 hover:text-blue-600 rounded transition-colors"
          >
            <ChevronDown size={15} className={`transition-transform ${isOpen ? 'rotate-180 text-blue-600' : ''}`} />
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto py-1">
          {filteredOptions.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-400 italic text-center">
              No se encontraron sucursales para "{query}"
            </div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = String(opt.val) === String(value ?? '');
              const isHighlighted = idx === highlightedIndex;
              return (
                <button
                  key={`${opt.val}-${idx}`}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(opt);
                  }}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between gap-2 transition-colors ${
                    isSelected
                      ? 'bg-blue-50 text-blue-700 font-bold'
                      : isHighlighted
                        ? 'bg-slate-100 text-slate-900 font-medium'
                        : 'text-slate-700 font-medium hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check size={14} className="text-blue-600 shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

// Helper para renderizar campos - Movido fuera del componente para evitar recreación y pérdida de foco
const DataField = ({ label, value, name, type = "text", options = null, searchable = false, prefix = "", isEditing, onChange, displayValue: customDisplayValue }: {
  label: string,
  value: any,
  name: string,
  type?: string,
  options?: any,
  searchable?: boolean,
  prefix?: string,
  isEditing: boolean,
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void,
  displayValue?: string
}) => {

  // Lógica inteligente para mostrar el texto de la opción en lugar del ID (valor) cuando estamos en modo lectura
  const displayValue = customDisplayValue || (options
    ? options.find((opt: any) => String(opt.val) === String(value))?.label || value || '---'
    : value || '---');

  return (
    <div className="flex flex-col space-y-1">
      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{label}</span>
      {isEditing ? (
        options && !searchable ? (
          <select
            name={name}
            value={value || ''}
            onChange={onChange}
            className="w-full bg-blue-50/50 border-b-2 border-blue-200 p-1.5 text-sm font-medium focus:border-blue-500 outline-none transition-colors"
          >
            {options.map((opt: any) => <option key={opt.val} value={opt.val}>{opt.label}</option>)}
          </select>
        ) : options && searchable ? (
          <SearchableOptionSelect
            name={name}
            value={value}
            options={options}
            onChange={onChange}
          />
        ) : (
          <div className="relative">
            {prefix && <span className="absolute left-2 top-1.5 text-slate-500 text-sm font-bold">{prefix}</span>}
            <input
              type={type}
              name={name}
              value={value || ''}
              onChange={onChange}
              className={`w-full bg-blue-50/50 border-b-2 border-blue-200 p-1.5 text-sm font-medium focus:border-blue-500 outline-none transition-colors ${prefix ? 'pl-6' : ''}`}
            />
          </div>
        )
      ) : (
        <span className="text-slate-900 font-semibold text-sm border-b border-transparent">
          {prefix}{displayValue}
        </span>
      )}
    </div>
  );
};

const EmployeeModal: React.FC<EmployeeModalProps> = ({ employee, onClose }) => {
  const { updateEmployee, deleteEmployee, employees, sites, contratos, digitalDocuments, fetchContratos, showNotification, currentUser } = useAppStore();
  const liveEmployee = useMemo(
    () => employees.find(e => e.id === employee.id) || employee,
    [employees, employee]
  );
  const [isEditing, setIsEditing] = useState(false);
  const [editData, setEditData] = useState<Employee>(liveEmployee);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showEmissionV2Modal, setShowEmissionV2Modal] = useState(false);

  useEffect(() => {
    if (!isEditing) {
      setEditData(liveEmployee);
    }
  }, [liveEmployee, isEditing]);

  // Modal para contratos
  const [contractModalState, setContractModalState] = useState<{
    isOpen: boolean;
    mode: 'create' | 'renew' | 'edit' | 'link_doc';
    contratoAnterior?: Contrato | null;
    contratoToEdit?: Contrato | null;
  }>({
    isOpen: false,
    mode: 'create',
    contratoAnterior: null,
    contratoToEdit: null
  });

  // Contratos estructurados del trabajador ordenados por prioridad (Principal vigente > Part-Time vigente > históricos)
  const workerContracts = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    return sortContractsByPriority(
      (contratos || []).filter(c => c.colaboradorId === employee.id && c.estado !== 'anulado'),
      today
    );
  }, [contratos, employee.id]);

  // Estado operativo calculado / asignado
  const operationalStatus = useMemo(() => {
    return resolveEmployeeOperationalStatus(editData);
  }, [editData]);

  // Contrato activo y situación de vigencia calculada
  const contractStatusInfo = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    
    if (workerContracts.length === 0) {
      if (liveEmployee.fechaInicioContrato) {
        const isExp = Boolean(liveEmployee.fechaTerminoContrato && liveEmployee.fechaTerminoContrato < today);
        return {
          status: isExp ? 'vencido_legacy' : 'vigente_legacy',
          label: isExp ? 'Caducado (Ficha - Requiere Regularización)' : 'Vigente (Ficha - Sin Contrato Estructurado)',
          badgeColor: isExp ? 'bg-rose-100 text-rose-800 border-rose-300' : 'bg-blue-100 text-blue-800 border-blue-300',
          activeContract: null,
          isLegacyOnly: true
        };
      }
      return {
        status: 'sin_contrato',
        label: 'Sin Contrato Registrado',
        badgeColor: 'bg-red-100 text-red-800 border-red-300',
        activeContract: null,
        isLegacyOnly: false
      };
    }

    const active = workerContracts.find(c => {
      if (c.estado !== 'vigente' && c.estado !== 'pendiente_firma') return false;
      if (c.fechaTermino && c.fechaTermino < today) return false;
      return true;
    }) || workerContracts[0];

    if (!active) {
      return {
        status: 'sin_contrato',
        label: 'Sin Contrato Activo',
        badgeColor: 'bg-red-100 text-red-800 border-red-300',
        activeContract: null,
        isLegacyOnly: false
      };
    }

    if (active.estado === 'desvinculado' || active.estado === 'finiquitado') {
      return {
        status: 'desvinculado',
        label: active.estado === 'finiquitado' ? 'Finiquitado' : 'Desvinculado',
        badgeColor: 'bg-slate-100 text-slate-700 border-slate-300',
        activeContract: active,
        isLegacyOnly: false
      };
    }

    if (active.estado === 'pendiente_firma') {
      return {
        status: 'pendiente_firma',
        label: 'Pendiente de Firma',
        badgeColor: 'bg-purple-100 text-purple-800 border-purple-300',
        activeContract: active,
        isLegacyOnly: false
      };
    }

    if (active.fechaTermino) {
      const fTerm = new Date(active.fechaTermino + 'T00:00:00');
      const fToday = new Date(today + 'T00:00:00');
      const diffDays = Math.ceil((fTerm.getTime() - fToday.getTime()) / (1000 * 60 * 60 * 24));

      if (diffDays < 0) {
        return {
          status: 'vencido',
          label: `Caducado (Venció hace ${Math.abs(diffDays)} días)`,
          badgeColor: 'bg-rose-100 text-rose-800 border-rose-300',
          activeContract: active,
          isLegacyOnly: false
        };
      }
      if (diffDays <= 30) {
        return {
          status: 'por_vencer',
          label: `Por Vencer (${diffDays} días restantes)`,
          badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
          activeContract: active,
          isLegacyOnly: false
        };
      }
    }

    return {
      status: 'vigente',
      label: 'Vigente al Día',
      badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      activeContract: active,
      isLegacyOnly: false
    };
  }, [workerContracts, employee]);

  const calculateAge = (dateString?: string) => {
    if (!dateString) return 'N/A';
    const today = new Date();
    const birthDate = new Date(dateString);
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    return age + ' años';
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    if (name === 'estadoOperativo') {
      const isAct = value !== 'inactivo';
      setEditData(prev => ({ ...prev, estadoOperativo: value as any, isActive: isAct }));
      return;
    }
    if (name === 'currentSiteId') {
      const parsedSiteId = value === '' || value === '0' ? 0 : (isNaN(Number(value)) ? (value as any) : Number(value));
      setEditData(prev => ({ ...prev, currentSiteId: parsedSiteId }));
      return;
    }
    setEditData(prev => ({ ...prev, [name]: value }));
  };

  const handleSave = async () => {
    const rutNorm = normalizeRut(editData.rut);
    if (!rutNorm || rutNorm.length < 7) {
      showNotification('El RUT es obligatorio y no puede quedar vacío.', 'error');
      return;
    }
    try {
      await updateEmployee(employee.id, { ...editData, rut: editData.rut.trim() });
      setIsEditing(false);
    } catch {
      // El store ya gestiona y notifica el error al usuario
    }
  };

  const handleDeleteClick = () => {
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    await deleteEmployee(employee.id);
    onClose();
  };

  // Formateador de moneda
  const formatCurrency = (amount?: number) => {
    if (!amount) return '';
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' }).format(amount);
  };

  // VISTA DE CONFIRMACIÓN
  if (showDeleteConfirm) {
    return (
      <div className="fixed inset-0 bg-black/60 backdrop-blur-md flex items-center justify-center p-4 z-[60] animate-in fade-in duration-200">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8 text-center space-y-6 animate-in zoom-in-95 duration-200 border-2 border-red-100">
          <div className="mx-auto w-16 h-16 bg-red-100 rounded-full flex items-center justify-center text-red-600 shadow-sm">
            <AlertTriangle size={32} />
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-900 leading-tight">¿Está seguro que desea eliminar a este colaborador?</h3>
            <p className="text-slate-500 mt-3 font-medium text-sm leading-relaxed">
              Esta acción eliminará permanentemente la ficha de <span className="font-bold text-slate-800">{employee.firstName} {employee.lastNamePaterno}</span>. No podrá recuperar la información después de esta eliminación.
            </p>
          </div>

          <div className="flex gap-4 pt-4">
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(false)}
              className="flex-1 px-4 py-3 border border-slate-300 rounded-xl text-slate-700 font-bold hover:bg-slate-50 transition"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              className="flex-1 px-4 py-3 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 transition shadow-lg shadow-red-200 flex items-center justify-center gap-2"
            >
              <Trash2 size={20} /> Eliminar
            </button>
          </div>
        </div>
      </div>
    );
  }

  // VISTA NORMAL
  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-in fade-in duration-300">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-hidden flex flex-col border border-slate-200">

        {/* Cabecera Estilo Perfil */}
        <div className="relative bg-slate-50 border-b border-slate-100 p-6">
          <div className="flex flex-col md:flex-row items-center gap-6">
            <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center text-white text-3xl font-bold shadow-lg shadow-blue-200">
              {employee.firstName[0]}{employee.lastNamePaterno[0]}
            </div>

            <div className="flex-1 text-center md:text-left">
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2">
                <h2 className="text-2xl font-black text-slate-900 uppercase">
                  {employee.firstName} {employee.lastNamePaterno} {employee.lastNameMaterno}
                </h2>
                <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                  operationalStatus === 'en_servicio' ? 'bg-emerald-50 text-emerald-700 border-emerald-300' :
                  operationalStatus === 'reserva' ? 'bg-blue-50 text-blue-700 border-blue-300' :
                  operationalStatus === 'por_revisar' ? 'bg-amber-50 text-amber-700 border-amber-300' :
                  'bg-rose-50 text-rose-700 border-rose-300'
                }`}>
                  {operationalStatus === 'en_servicio' ? 'En servicio' :
                   operationalStatus === 'reserva' ? 'Reserva para coberturas' :
                   operationalStatus === 'por_revisar' ? 'Por revisar' : 'Inactivo'}
                </span>
                {!employee.isActive && (
                  <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-slate-100 text-slate-500 border border-slate-200">
                    Baja / Inactivo
                  </span>
                )}
              </div>
              <p className="text-slate-500 font-medium flex items-center justify-center md:justify-start gap-2 mt-1">
                <Shield size={14} className="text-blue-500" /> {employee.cargo} • ID: {employee.rut}
              </p>
              <div className="mt-2">
                <GeneratePasswordButton employee={employee} />
              </div>
            </div>

            <div className="flex gap-2">
              {!isEditing ? (
                <button
                  onClick={() => {
                    const fallbackSiteId =
                      !editData.currentSiteId || Number(editData.currentSiteId) <= 0
                        ? workerContracts[0]?.sucursalId && String(workerContracts[0].sucursalId) !== '0'
                          ? (isNaN(Number(workerContracts[0].sucursalId)) ? (workerContracts[0].sucursalId as any) : Number(workerContracts[0].sucursalId))
                          : 0
                        : editData.currentSiteId;
                    setEditData(prev => ({ ...prev, currentSiteId: fallbackSiteId }));
                    setIsEditing(true);
                  }}
                  className="flex items-center gap-2 px-5 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl hover:bg-slate-50 transition shadow-sm font-bold text-sm"
                >
                  <Edit2 size={16} className="text-blue-600" /> Editar Ficha
                </button>
              ) : (
                <>
                  <button onClick={() => setIsEditing(false)} className="px-5 py-2.5 text-slate-500 font-bold text-sm hover:text-slate-800 transition">Cancelar</button>
                  <button onClick={handleSave} className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition shadow-lg shadow-blue-200 font-bold text-sm">
                    <Save size={16} /> Guardar Cambios
                  </button>
                </>
              )}
              <button onClick={onClose} className="p-2.5 text-slate-400 hover:text-slate-900 transition bg-white border border-slate-200 rounded-xl ml-2"><X /></button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 bg-white space-y-8">

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

            {/* SECCIÓN: IDENTIFICACIÓN */}
            <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm hover:shadow-md transition-shadow">
              <h3 className="flex items-center gap-2 text-xs font-black text-blue-600 uppercase tracking-widest mb-6 pb-2 border-b border-blue-50">
                <User size={14} /> Datos de Identidad
              </h3>
              <div className="grid grid-cols-2 gap-x-6 gap-y-5">
                <DataField label="Nombres" value={editData.firstName} name="firstName" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Apellido Paterno" value={editData.lastNamePaterno} name="lastNamePaterno" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Apellido Materno" value={editData.lastNameMaterno} name="lastNameMaterno" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="RUT / ID" value={editData.rut} name="rut" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Código Interno" value={editData.codigo} name="codigo" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Nacimiento" value={editData.fechaNacimiento?.split('T')[0]} displayValue={editData.fechaNacimiento ? formatDateDDMMYYYY(editData.fechaNacimiento) : 'N/A'} name="fechaNacimiento" type="date" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Nacionalidad" value={editData.nacionalidad} name="nacionalidad" isEditing={isEditing} onChange={handleInputChange} />

              </div>
            </div>

            {/* SECCIÓN: CONTACTO */}
            <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm hover:shadow-md transition-shadow">
              <h3 className="flex items-center gap-2 text-xs font-black text-indigo-600 uppercase tracking-widest mb-6 pb-2 border-b border-indigo-50">
                <MapPin size={14} /> Contacto y Residencia
              </h3>
              <div className="space-y-5">
                <DataField label="Dirección Particular" value={editData.direccion} name="direccion" isEditing={isEditing} onChange={handleInputChange} />
                <div className="grid grid-cols-2 gap-6">
                  <DataField label="Teléfono" value={editData.phone} name="phone" isEditing={isEditing} onChange={handleInputChange} />
                  <DataField label="Correo Electrónico" value={editData.email} name="email" isEditing={isEditing} onChange={handleInputChange} />
                </div>
              </div>
            </div>

            {/* SECCIÓN: PREVISIÓN Y BIENESTAR */}
            <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm hover:shadow-md transition-shadow">
              <h3 className="flex items-center gap-2 text-xs font-black text-rose-600 uppercase tracking-widest mb-6 pb-2 border-b border-rose-50">
                <Heart size={14} /> Previsión y Bienestar
              </h3>
              <div className="grid grid-cols-2 gap-x-6 gap-y-5">
                <DataField
                  label="Estado Civil"
                  value={editData.estadoCivil}
                  name="estadoCivil"
                  isEditing={isEditing}
                  onChange={handleInputChange}
                  options={[
                    { val: 'Soltero', label: 'Soltero/a' },
                    { val: 'Casado', label: 'Casado/a' },
                    { val: 'Divorciado', label: 'Divorciado/a' },
                    { val: 'Viudo', label: 'Viudo/a' }
                  ]}
                />
                <DataField label="Sistema Salud" value={editData.salud} name="salud" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="AFP / Previsión" value={editData.afp} name="afp" isEditing={isEditing} onChange={handleInputChange} />
                <div className="flex flex-col space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Edad Actual</span>
                  <span className="text-slate-900 font-semibold text-sm">{calculateAge(employee.fechaNacimiento)}</span>
                </div>
              </div>
              <div className="mt-4 pt-4 border-t border-slate-50 space-y-4">
                <DataField label="Información Bancaria" value={editData.bancoInfo} name="bancoInfo" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Contacto Emergencia" value={editData.contactoFamiliar} name="contactoFamiliar" isEditing={isEditing} onChange={handleInputChange} />
              </div>
            </div>

            {/* SECCIÓN: UNIFORME Y EPP */}
            <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm hover:shadow-md transition-shadow">
              <h3 className="flex items-center gap-2 text-xs font-black text-orange-600 uppercase tracking-widest mb-6 pb-2 border-b border-orange-50">
                <Shield size={14} /> Uniforme y EPP (Tallas)
              </h3>
              <div className="grid grid-cols-3 gap-x-4 gap-y-5">
                <DataField label="Pantalón" value={editData.tallePantalon} name="tallePantalon" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Camisa" value={editData.talleCamisa} name="talleCamisa" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Chaqueta" value={editData.talleChaqueta} name="talleChaqueta" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Polar" value={editData.tallePolar} name="tallePolar" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Geólogo" value={editData.talleGeologo} name="talleGeologo" isEditing={isEditing} onChange={handleInputChange} />
                <DataField label="Calzado" value={editData.talleCalzado} name="talleCalzado" isEditing={isEditing} onChange={handleInputChange} />
              </div>
            </div>

            {/* SECCIÓN: LABORAL Y DOCUMENTOS */}
            <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm hover:shadow-md transition-shadow">
              <h3 className="flex items-center gap-2 text-xs font-black text-emerald-600 uppercase tracking-widest mb-6 pb-2 border-b border-emerald-50">
                <Briefcase size={14} /> Información Laboral
              </h3>
              <div className="grid grid-cols-2 gap-x-6 gap-y-5 mb-6">
                <DataField
                  label="Cargo Actual"
                  value={editData.cargo}
                  name="cargo"
                  isEditing={isEditing}
                  onChange={handleInputChange}
                  options={[
                    { val: 'Admin', label: 'Admin' },
                    { val: 'Supervisor', label: 'Supervisor' },
                    { val: 'GUARDIA DE SEGURIDAD', label: 'GUARDIA DE SEGURIDAD' }
                  ]}
                />
                <DataField
                  label="Sucursal Asignada"
                  value={
                    isEditing
                      ? (editData.currentSiteId && String(editData.currentSiteId) !== '0' ? editData.currentSiteId : '')
                      : (editData.currentSiteId && Number(editData.currentSiteId) > 0
                          ? editData.currentSiteId
                          : (workerContracts[0]?.sucursalId && String(workerContracts[0].sucursalId) !== '0'
                              ? (isNaN(Number(workerContracts[0].sucursalId)) ? workerContracts[0].sucursalId : Number(workerContracts[0].sucursalId))
                              : ''))
                  }
                  name="currentSiteId"
                  isEditing={isEditing}
                  searchable={true}
                  onChange={handleInputChange}
                  options={[
                    { val: '', label: 'Sin Asignar' },
                    ...[...sites]
                      .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }))
                      .map(s => ({ val: s.id, label: s.name }))
                  ]}
                />

                <DataField
                  label="Rol de Sistema"
                  value={editData.role}
                  name="role"
                  isEditing={isEditing}
                  onChange={handleInputChange}
                  options={[
                    { val: 'worker', label: 'Guardia / Operativo' },
                    { val: 'supervisor', label: 'Supervisor' },
                    { val: 'admin', label: 'Administrador' },
                    { val: 'mandante', label: 'Mandante / Cliente' },
                    { val: 'rrhh', label: 'RR. HH.' }
                  ]}
                />

                <DataField
                  label="Estado Operativo"
                  value={editData.estadoOperativo || operationalStatus}
                  name="estadoOperativo"
                  isEditing={isEditing && (currentUser?.role === 'admin' || currentUser?.role === 'rrhh')}
                  onChange={handleInputChange}
                  options={[
                    { val: 'en_servicio', label: 'En servicio' },
                    { val: 'reserva', label: 'Reserva para coberturas' },
                    { val: 'por_revisar', label: 'Por revisar' },
                    { val: 'inactivo', label: 'Inactivo' }
                  ]}
                />

                <div className="flex flex-col space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Carpeta Dropbox / Repositorio</span>
                  {isEditing ? (
                    <input
                      type="url"
                      name="dropboxUrl"
                      value={editData.dropboxUrl || ''}
                      placeholder="https://www.dropbox.com/..."
                      onChange={handleInputChange}
                      className="w-full bg-blue-50/50 border-b-2 border-blue-200 p-1.5 text-xs font-medium focus:border-blue-500 outline-none transition-colors"
                    />
                  ) : editData.dropboxUrl ? (
                    <a
                      href={editData.dropboxUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:text-blue-800 font-semibold text-xs flex items-center gap-1.5 transition underline mt-1"
                      title="Abrir carpeta de documentación externa en Dropbox"
                    >
                      <ExternalLink size={13} /> Abrir carpeta en Dropbox
                    </a>
                  ) : (
                    <span className="text-slate-400 font-semibold text-xs mt-1">Sin enlace registrado</span>
                  )}
                </div>

                <DataField
                  label="Vencimiento OS10"
                  value={editData.fechaVencimientoOS10?.split('T')[0]}
                  displayValue={editData.fechaVencimientoOS10 ? formatDateDDMMYYYY(editData.fechaVencimientoOS10) : 'Pendiente'}
                  name="fechaVencimientoOS10"
                  type="date"
                  isEditing={isEditing}
                  onChange={handleInputChange}
                />

                <DataField
                  label="Inicio Contrato"
                  value={(contractStatusInfo.activeContract?.fechaInicio || editData.fechaInicioContrato)?.split('T')[0]}
                  displayValue={(contractStatusInfo.activeContract?.fechaInicio || editData.fechaInicioContrato) ? formatDateDDMMYYYY(contractStatusInfo.activeContract?.fechaInicio || editData.fechaInicioContrato) : 'No registrada'}
                  name="fechaInicioContrato"
                  type="date"
                  isEditing={isEditing}
                  onChange={handleInputChange}
                />

                <DataField
                  label="Tipo de Contrato"
                  value={contractStatusInfo.activeContract?.tipo || editData.tipoContrato || 'Plazo Fijo'}
                  name="tipoContrato"
                  isEditing={isEditing}
                  onChange={handleInputChange}
                  options={[
                    { val: 'Plazo Fijo', label: 'Plazo Fijo' },
                    { val: 'Indefinido', label: 'Indefinido' },
                    { val: 'Obra y Faena', label: 'Obra y Faena' },
                    { val: 'Part-Time', label: 'Part-Time' },
                    { val: 'Falabella Part-Time', label: 'Falabella Part-Time' }
                  ]}
                />

                {(contractStatusInfo.activeContract?.tipo || editData.tipoContrato) !== 'Indefinido' && (
                  <DataField
                    label="Término Contrato"
                    value={(contractStatusInfo.activeContract?.fechaTermino || editData.fechaTerminoContrato)?.split('T')[0]}
                    displayValue={(contractStatusInfo.activeContract?.fechaTermino || editData.fechaTerminoContrato) ? formatDateDDMMYYYY(contractStatusInfo.activeContract?.fechaTermino || editData.fechaTerminoContrato) : 'No registrada'}
                    name="fechaTerminoContrato"
                    type="date"
                    isEditing={isEditing}
                    onChange={handleInputChange}
                  />
                )}

                <DataField
                  label="Sueldo Líquido"
                  value={editData.sueldoLiquido}
                  displayValue={editData.sueldoLiquido ? formatCurrency(editData.sueldoLiquido) : '---'}
                  name="sueldoLiquido"
                  type="number"
                  isEditing={isEditing}
                  onChange={handleInputChange}
                />

              </div>
            </div>

          </div>

          {/* SECCIÓN CONTRACTUAL CENTRALIZADA */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-6">
            
            {/* 1. Resumen Contractual Actual */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <FileText className="text-blue-600" size={18} />
                  <h3 className="text-xs font-black text-slate-800 uppercase tracking-widest">
                    Situación Contractual Actual
                  </h3>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`px-3 py-1 rounded-full text-xs font-bold border ${contractStatusInfo.badgeColor}`}>
                    {contractStatusInfo.label}
                  </span>
                  {(currentUser?.role === 'admin' || currentUser?.role === 'rrhh') && (
                    <>
                      {contractStatusInfo.activeContract && (
                        <button
                          type="button"
                          onClick={() => setContractModalState({
                            isOpen: true,
                            mode: 'renew',
                            contratoAnterior: contractStatusInfo.activeContract
                          })}
                          className="px-3 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 rounded-lg text-xs font-bold flex items-center gap-1.5 transition"
                          title="Iniciar renovación contractual"
                        >
                          <RefreshCw size={13} /> Renovar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setContractModalState({
                          isOpen: true,
                          mode: 'create',
                          contratoAnterior: contractStatusInfo.activeContract || null
                        })}
                        className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                      >
                        <Plus size={13} /> Regularizar
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowEmissionV2Modal(true)}
                        className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                        title="Emitir contrato Word + PDF con firma digital (V2)"
                      >
                        <FileText size={13} /> Emitir V2
                      </button>
                    </>
                  )}
                </div>
              </div>

              {contractStatusInfo.activeContract ? (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">Tipo de Contrato</span>
                    <span className="font-bold text-slate-800">{contractStatusInfo.activeContract.tipo}</span>
                  </div>
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">Fecha Inicio</span>
                    <span className="font-bold text-slate-800">{formatDateDDMMYYYY(contractStatusInfo.activeContract.fechaInicio)}</span>
                  </div>
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">Fecha Término</span>
                    <span className="font-bold text-slate-800">
                      {contractStatusInfo.activeContract.fechaTermino ? formatDateDDMMYYYY(contractStatusInfo.activeContract.fechaTermino) : 'Sin fecha de término'}
                    </span>
                  </div>
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">Respaldo Documental</span>
                    <span className="font-bold text-slate-800 capitalize">
                      {contractStatusInfo.activeContract.estadoDocumental?.replace('_', ' ') || 'No adjunto'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-3">
                  <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Información contractual pendiente de regularización</p>
                    <p className="text-[11px] text-amber-800 mt-0.5">
                      Este colaborador no cuenta con un contrato canónico estructurado en el sistema. Puedes crear su registro contractual manual o vincular su documento físico/digital directamente.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Historial de Contratos Estructurados */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-2">
                  <Clock size={15} className="text-slate-400" />
                  Historial de Contratos Registrados ({workerContracts.length})
                </h4>
              </div>

              {workerContracts.length === 0 ? (
                <div className="py-8 flex flex-col items-center justify-center bg-white rounded-xl border-2 border-dashed border-slate-200 text-center p-4">
                  <FileText size={32} className="text-slate-300 mb-2" />
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Sin contratos registrados en el historial</p>
                  <p className="text-[11px] text-slate-400 mt-1 max-w-sm">
                    Los contratos generados o regularizados para este colaborador aparecerán listados aquí con trazabilidad completa.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {workerContracts.map((c) => {
                    const badgeInfo = evaluateContractBadge(c);
                    const canRenew = !badgeInfo.isCaducado && (c.estado === 'vigente' || badgeInfo.status === 'vigente');
                    const linkedDoc = c.documentoId ? digitalDocuments.find(d => d.id === c.documentoId) : undefined;
                    const resolvedDocStatus = linkedDoc?.status === 'signed'
                      ? 'firmado_digital'
                      : (c.estadoDocumental || (linkedDoc ? 'pendiente_firma' : 'no_adjunto'));
                    const resolvedPdfUrl = linkedDoc?.signedUrl || c.googleDriveUrl || linkedDoc?.originalUrl;

                    return (
                      <div 
                        key={c.id} 
                        className="bg-white border border-slate-200 rounded-xl p-4 hover:border-blue-300 transition shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-800 text-sm">{c.tipo}</span>
                            {c.numeroRenovacion && c.numeroRenovacion > 1 && (
                              <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded text-[10px] font-bold">
                                Renovación #{c.numeroRenovacion}
                              </span>
                            )}
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${badgeInfo.badgeClass}`}>
                              {badgeInfo.label}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              resolvedDocStatus === 'firmado_digital' ? 'bg-teal-50 text-teal-700' :
                              resolvedDocStatus === 'firmado_externo' ? 'bg-blue-50 text-blue-700' :
                              resolvedDocStatus === 'pendiente_firma' ? 'bg-purple-50 text-purple-700 border border-purple-200' :
                              'bg-amber-50 text-amber-700'
                            }`}>
                              Doc: {resolvedDocStatus.replace('_', ' ')}
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                            <span>Vigencia: <strong className="text-slate-700">{formatDateDDMMYYYY(c.fechaInicio)}</strong> al <strong className="text-slate-700">{c.fechaTermino ? formatDateDDMMYYYY(c.fechaTermino) : 'Sin fecha de término'}</strong></span>
                            {c.cargo && <span>• Cargo: {c.cargo}</span>}
                            <span>• Registrado: {formatDateDDMMYYYY(c.creadoEn)}</span>
                          </div>

                          {c.observacionesDocumento && (
                            <p className="text-[10px] text-slate-400 italic">
                              Obs: {c.observacionesDocumento}
                            </p>
                          )}

                          {c.notaDesvinculacion && (
                            <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 mt-1">
                              <span className="font-bold text-slate-700">Nota desvinculación:</span>{' '}
                              {c.notaDesvinculacion}
                              {c.fechaDesvinculacion && (
                                <span className="text-slate-400 ml-1">
                                  ({formatDateDDMMYYYY(c.fechaDesvinculacion)})
                                </span>
                              )}
                            </p>
                          )}
                        </div>

                        {/* Acciones de cada contrato */}
                        <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                          {resolvedPdfUrl && (
                            <a
                              href={resolvedPdfUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold text-xs flex items-center gap-1 transition"
                              title="Ver documento adjunto"
                            >
                              <ExternalLink size={13} /> PDF
                            </a>
                          )}

                          {(currentUser?.role === 'admin' || currentUser?.role === 'rrhh') && (
                            <>
                              {canRenew && (
                                <button
                                  type="button"
                                  onClick={() => setContractModalState({
                                    isOpen: true,
                                    mode: 'renew',
                                    contratoAnterior: c
                                  })}
                                  className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg font-bold text-xs flex items-center gap-1 transition"
                                >
                                  <RefreshCw size={13} /> Renovar
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setContractModalState({
                                  isOpen: true,
                                  mode: 'edit',
                                  contratoToEdit: c
                                })}
                                className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-lg font-bold text-xs flex items-center gap-1 transition"
                              >
                                <Edit2 size={13} /> Editar
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

          </div>

          {/* Modal de Gestión Contractual */}
          {contractModalState.isOpen && (
            <ContractManagementModal
              isOpen={true}
              onClose={() => setContractModalState({ isOpen: false, mode: 'create' })}
              mode={contractModalState.mode}
              preselectedEmployee={liveEmployee}
              contratoAnterior={contractModalState.contratoAnterior}
              contratoToEdit={contractModalState.contratoToEdit}
              onSuccess={() => fetchContratos()}
            />
          )}

          {/* Modal de Emisión de Contrato V2 desde la Ficha */}
          {showEmissionV2Modal && (
            <ContractEmissionModalV2
              isOpen={showEmissionV2Modal}
              onClose={() => setShowEmissionV2Modal(false)}
              employees={employees}
              sites={sites}
              contratos={contratos}
              preselectedEmployee={liveEmployee}
              contratoAnterior={contractStatusInfo.activeContract}
              onEmitSuccess={() => {
                showNotification('Contrato V2 emitido y actualizado en la ficha.', 'success');
                fetchContratos();
              }}
            />
          )}

          {/* ZONA DE PELIGRO - ELIMINAR */}
          {isEditing && (
            <div className="mt-8 border-t-2 border-red-100 pt-6">
              <div className="bg-red-50 border border-red-200 rounded-xl p-5 flex flex-col md:flex-row items-center justify-between gap-4">
                <div>
                  <h4 className="text-red-700 font-bold flex items-center gap-2 mb-1">
                    <AlertCircle size={18} /> Zona de Peligro
                  </h4>
                  <p className="text-red-600 text-xs">
                    Eliminar a este colaborador borrará todos sus datos y registros de asistencia permanentemente.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDeleteClick}
                  className="bg-white border-2 border-red-200 text-red-600 hover:bg-red-600 hover:text-white hover:border-red-600 px-5 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm flex items-center gap-2 whitespace-nowrap"
                >
                  <Trash2 size={16} /> Eliminar Colaborador
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Footer de Estado de Sincronización */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 text-center">
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Sincronizado con base de datos en tiempo real • ASPRO APP v1.2</p>
        </div>
      </div>
    </div>
  );
};

export default EmployeeModal;
