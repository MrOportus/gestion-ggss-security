import { describe, it, expect } from 'vitest';
import { Contrato } from '../../../types/phase1';
import {
  pickPrimaryContract as getActiveContract,
  hasActivePrimaryContract,
  isPartTimeContractType,
  shouldSupersedeContract,
  sortContractsByPriority,
} from '../contractPriority';
import { ContractBindingService } from '../contractBindingService';

const makeContrato = (overrides: Partial<Contrato>): Contrato => ({
  id: 'c_default',
  colaboradorId: 'emp1',
  sucursalId: '100',
  tipo: 'Plazo Fijo',
  estado: 'vigente',
  fechaInicio: '2026-01-01',
  fechaTermino: '2026-12-31',
  creadoEn: '2026-01-01T10:00:00.000Z',
  creadoPor: 'admin',
  ...overrides,
});

describe('Prioridad contractual: Principal (Indefinido / Obra y Faena / Plazo Fijo) vs Part-Time', () => {
  const REF_DATE = '2026-12-10';

  it('detecta correctamente variantes de Part-Time', () => {
    expect(isPartTimeContractType('Part-Time')).toBe(true);
    expect(isPartTimeContractType('part time')).toBe(true);
    expect(isPartTimeContractType('Partime')).toBe(true);
    expect(isPartTimeContractType('Indefinido')).toBe(false);
    expect(isPartTimeContractType('Obra y Faena')).toBe(false);
    expect(isPartTimeContractType('Plazo Fijo')).toBe(false);
  });

  it('mantiene Indefinido como contrato principal por sobre un Part-Time vigente más reciente', () => {
    const indefinido = makeContrato({
      id: 'c_indef',
      sucursalId: '100',
      tipo: 'Indefinido',
      fechaTermino: undefined,
      creadoEn: '2025-05-01T10:00:00.000Z',
    });
    const partTime = makeContrato({
      id: 'c_pt',
      sucursalId: '200',
      tipo: 'Part-Time',
      fechaInicio: '2026-12-01',
      fechaTermino: '2026-12-31',
      creadoEn: '2026-12-01T10:00:00.000Z',
    });

    const sorted = sortContractsByPriority([partTime, indefinido], REF_DATE);
    expect(sorted[0].id).toBe('c_indef');
    expect(getActiveContract([partTime, indefinido], REF_DATE)?.id).toBe('c_indef');
  });

  it('mantiene Obra y Faena como contrato principal por sobre un Part-Time vigente', () => {
    const obra = makeContrato({
      id: 'c_obra',
      sucursalId: '100',
      tipo: 'Obra y Faena',
      fechaTermino: undefined,
    });
    const partTime = makeContrato({
      id: 'c_pt',
      sucursalId: '200',
      tipo: 'Part-Time',
      fechaInicio: '2026-12-05',
      fechaTermino: '2026-12-20',
    });

    expect(getActiveContract([partTime, obra], REF_DATE)?.id).toBe('c_obra');
  });

  it('mantiene Plazo Fijo vigente como principal por sobre un Part-Time de cobertura', () => {
    const plazoFijo = makeContrato({
      id: 'c_pf',
      sucursalId: '100',
      tipo: 'Plazo Fijo',
      fechaInicio: '2026-11-01',
      fechaTermino: '2027-01-31',
    });
    const partTime = makeContrato({
      id: 'c_pt',
      sucursalId: '200',
      tipo: 'Part-Time',
      fechaInicio: '2026-12-10',
      fechaTermino: '2027-02-28',
    });

    expect(getActiveContract([partTime, plazoFijo], REF_DATE)?.id).toBe('c_pf');
  });

  it('si el trabajador solo tiene Part-Time (sin contrato principal vigente), el Part-Time actúa como principal', () => {
    const partTime = makeContrato({
      id: 'c_pt_only',
      sucursalId: '200',
      tipo: 'Part-Time',
      fechaInicio: '2026-12-01',
      fechaTermino: '2026-12-31',
    });
    const oldExpiredPf = makeContrato({
      id: 'c_pf_old',
      sucursalId: '100',
      tipo: 'Plazo Fijo',
      fechaInicio: '2024-01-01',
      fechaTermino: '2024-03-31',
    });

    expect(hasActivePrimaryContract([partTime, oldExpiredPf], 'emp1', REF_DATE)).toBe(false);
    expect(getActiveContract([oldExpiredPf, partTime], REF_DATE)?.id).toBe('c_pt_only');
  });

  it('crear un Part-Time NUNCA reemplaza (renovado) un Indefinido, Obra y Faena ni Plazo Fijo vigente', () => {
    const indef = makeContrato({ tipo: 'Indefinido', sucursalId: '100', fechaTermino: undefined });
    const obra = makeContrato({ tipo: 'Obra y Faena', sucursalId: '100', fechaTermino: undefined });
    const pf = makeContrato({ tipo: 'Plazo Fijo', sucursalId: '100' });

    const incomingPT = { tipo: 'Part-Time', sucursalId: '200' };
    expect(shouldSupersedeContract(indef, incomingPT)).toBe(false);
    expect(shouldSupersedeContract(obra, incomingPT)).toBe(false);
    expect(shouldSupersedeContract(pf, incomingPT)).toBe(false);
  });

  it('renovar un Plazo Fijo reemplaza al Plazo Fijo anterior pero conserva un Part-Time activo en otra sucursal', () => {
    const oldPf = makeContrato({ id: 'c_pf1', tipo: 'Plazo Fijo', sucursalId: '100' });
    const parallelPT = makeContrato({ id: 'c_pt1', tipo: 'Part-Time', sucursalId: '200' });
    const sameSitePT = makeContrato({ id: 'c_pt_same', tipo: 'Part-Time', sucursalId: '100' });

    const incomingNewPf = { tipo: 'Plazo Fijo', sucursalId: '100' };
    expect(shouldSupersedeContract(oldPf, incomingNewPf)).toBe(true);
    expect(shouldSupersedeContract(parallelPT, incomingNewPf)).toBe(false);
    expect(shouldSupersedeContract(sameSitePT, incomingNewPf)).toBe(true);
  });

  it('dos contratos Part-Time en distintas sucursales pueden coexistir sin pisarse', () => {
    const ptSiteB = makeContrato({ tipo: 'Part-Time', sucursalId: '200' });
    expect(shouldSupersedeContract(ptSiteB, { tipo: 'Part-Time', sucursalId: '300' })).toBe(false);
    expect(shouldSupersedeContract(ptSiteB, { tipo: 'Part-Time', sucursalId: '200' })).toBe(true);
  });

  it('en Gestión de Turnos el trabajador es compatible simultáneamente en su sucursal principal y en la sucursal Part-Time', () => {
    const principal = makeContrato({
      id: 'c_main',
      sucursalId: '100',
      tipo: 'Indefinido',
      fechaInicio: '2025-01-01',
      fechaTermino: undefined,
    });
    const coberturaPT = makeContrato({
      id: 'c_pt',
      sucursalId: '200',
      tipo: 'Part-Time',
      fechaInicio: '2026-12-01',
      fechaTermino: '2026-12-31',
    });

    const evalPrincipal = ContractBindingService.evaluateTurno('emp1', '100', '2026-12-15', [principal, coberturaPT]);
    const evalCobertura = ContractBindingService.evaluateTurno('emp1', '200', '2026-12-15', [principal, coberturaPT]);

    expect(evalPrincipal).toEqual({ estado: 'compatible', contratoId: 'c_main' });
    expect(evalCobertura).toEqual({ estado: 'compatible', contratoId: 'c_pt' });
  });
});
