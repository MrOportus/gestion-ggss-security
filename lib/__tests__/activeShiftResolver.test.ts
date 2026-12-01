import { describe, expect, it } from 'vitest';
import { resolveActiveShiftLog, resolveWorkerActiveSite } from '../activeShiftResolver';
import type { AttendanceLog, Site } from '../../types';

const SITES: Site[] = [
  { id: 1787241336554, name: 'Consorcio FSL SpA', address: 'Av. Principal 100', active: true },
  { id: 200001, name: 'Sermisur', address: 'Calle 2', active: true },
];

describe('activeShiftResolver', () => {
  it('ignora turnos fantasma (estado ABIERTO + status completed) y devuelve el turno activo real del día', () => {
    // Caso real Claudia 30/11: check_in viejo del 22/11 zombi + check_out del 22/11 + turno manual activo del 30/11
    const logs = [
      {
        id: 'manual_att_check_in_emp1_2026-11-30',
        employeeId: 'emp1',
        type: 'check_in',
        status: 'active',
        timestamp: '2026-11-30T10:30:00.000Z',
        siteId: 1787241336554,
        siteName: 'Consorcio FSL SpA',
        shiftId: 'prog_1787241336554_emp1_2026-11-30',
      },
      {
        id: 'att_out_22',
        employeeId: 'emp1',
        type: 'check_out',
        estado: 'CERRADO',
        timestamp: '2026-11-22T22:13:55.000Z',
        siteId: 1787241336554,
      },
      {
        id: 'att_zombie_22',
        employeeId: 'emp1',
        type: 'check_in',
        estado: 'ABIERTO',
        status: 'completed',
        timestamp: '2026-11-22T10:15:28.000Z',
        siteId: 1787241336554,
        shiftId: 'prog_1787241336554_emp1_2026-11-22',
      },
    ] as unknown as AttendanceLog[];

    const active = resolveActiveShiftLog(logs, 'emp1');
    expect(active?.id).toBe('manual_att_check_in_emp1_2026-11-30');
    expect(active?.shiftId).toBe('prog_1787241336554_emp1_2026-11-30');
  });

  it('devuelve undefined si solo existe un turno fantasma antiguo ya cerrado por check_out', () => {
    const logs = [
      {
        id: 'att_out_22',
        employeeId: 'emp1',
        type: 'check_out',
        estado: 'CERRADO',
        timestamp: '2026-11-22T22:13:55.000Z',
        siteId: 1787241336554,
      },
      {
        id: 'att_zombie_22',
        employeeId: 'emp1',
        type: 'check_in',
        estado: 'ABIERTO',
        timestamp: '2026-11-22T10:15:28.000Z',
        siteId: 1787241336554,
      },
    ] as unknown as AttendanceLog[];

    expect(resolveActiveShiftLog(logs, 'emp1')).toBeUndefined();
  });

  it('mantiene activo un turno en vivo actual sin afectar sesiones en curso', () => {
    const logs = [
      {
        id: 'att_live_now',
        employeeId: 'emp2',
        type: 'check_in',
        estado: 'ABIERTO',
        timestamp: '2026-11-30T22:54:42.000Z',
        siteId: 200001,
        siteName: 'Sermisur',
      },
      {
        id: 'att_prev_out',
        employeeId: 'emp2',
        type: 'check_out',
        estado: 'CERRADO',
        timestamp: '2026-11-29T22:00:00.000Z',
        siteId: 200001,
      },
    ] as unknown as AttendanceLog[];

    const active = resolveActiveShiftLog(logs, 'emp2');
    expect(active?.id).toBe('att_live_now');
  });

  it('resuelve la misma sucursal para Novedades y Rondas incluso cuando employee.currentSiteId es 0', () => {
    const site = resolveWorkerActiveSite(
      SITES,
      { siteId: 1787241336554, siteName: 'Consorcio FSL SpA' },
      { currentSiteId: 0 },
      null,
    );
    expect(site?.id).toBe(1787241336554);
    expect(site?.name).toBe('Consorcio FSL SpA');
  });

  it('resuelve sucursal desde programación del día si aún no hay check_in y currentSiteId es 0', () => {
    const site = resolveWorkerActiveSite(
      SITES,
      undefined,
      { currentSiteId: 0 },
      '1787241336554',
    );
    expect(site?.id).toBe(1787241336554);
  });
});
