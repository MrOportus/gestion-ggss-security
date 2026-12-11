import { describe, expect, it } from 'vitest';
import {
  buildSignedFileName,
  buildUniqueZipEntryPath,
  buildZipArchiveFileName,
  resolveDocumentSite,
  sanitizeFileNameSegment,
} from '../documentDownloadService';

describe('documentDownloadService', () => {
  it('mantiene el nombre original del archivo y agrega sufijo Firmado.pdf', () => {
    expect(
      buildSignedFileName({
        originalFileName: 'Liquidaciones Septiembre Besalco basaez.pdf',
        title: 'Liquidaciones Septiembre Besalco basaez',
      }),
    ).toBe('Liquidaciones Septiembre Besalco basaez Firmado.pdf');
  });

  it('usa title como respaldo para documentos históricos sin originalFileName', () => {
    expect(
      buildSignedFileName({
        title: 'Anexo Horario Carla Ibarra',
      }),
    ).toBe('Anexo Horario Carla Ibarra Firmado.pdf');
  });

  it('no duplica el sufijo Firmado si el archivo ya terminaba en Firmado', () => {
    expect(
      buildSignedFileName({
        originalFileName: 'Anexo Juan Perez Firmado.pdf',
        title: 'Anexo Juan Perez Firmado',
      }),
    ).toBe('Anexo Juan Perez Firmado.pdf');
  });

  it('sanitiza caracteres prohibidos por Windows/ZIP sin destruir espacios ni tildes', () => {
    expect(sanitizeFileNameSegment('Anexo: 01/12 * Juan?')).toBe('Anexo 01 12 Juan');
    expect(
      buildSignedFileName({
        originalFileName: 'Liquidación: Nov/2026 - José.pdf',
        title: 'Liquidación',
      }),
    ).toBe('Liquidación Nov 2026 - José Firmado.pdf');
  });

  it('genera rutas únicas dentro del ZIP con y sin subcarpetas por tipo', () => {
    const used = new Set<string>();
    expect(buildUniqueZipEntryPath('Liquidación de Sueldo', 'Liq Juan Firmado.pdf', used)).toBe(
      'Liquidación de Sueldo/Liq Juan Firmado.pdf',
    );
    expect(buildUniqueZipEntryPath('Liquidación de Sueldo', 'Liq Juan Firmado.pdf', used)).toBe(
      'Liquidación de Sueldo/Liq Juan Firmado (2).pdf',
    );
    expect(buildUniqueZipEntryPath(null, 'Anexo Maria Firmado.pdf', used)).toBe(
      'Anexo Maria Firmado.pdf',
    );
  });

  it('resuelve la sucursal desde doc.siteId, ficha del empleado o contrato vigente', () => {
    const sites = [
      { id: 1787241336554, name: 'Consorcio FSL SpA' },
      { id: 1788954518189, name: 'Sermisur' },
    ];
    const employees = [
      { id: 'emp1', currentSiteId: 1787241336554 },
      { id: 'emp2', currentSiteId: 0 },
    ];
    const contratos = [
      { colaboradorId: 'emp2', sucursalId: '1788954518189', estado: 'vigente' as const },
    ];

    // 1. Desde doc.siteId
    expect(
      resolveDocumentSite(
        { assignedTo: 'emp2', siteId: 1787241336554, siteName: 'Consorcio FSL SpA' },
        employees,
        sites,
        contratos,
      ),
    ).toEqual({ siteId: '1787241336554', siteName: 'Consorcio FSL SpA' });

    // 2. Histórico sin doc.siteId -> ficha
    expect(resolveDocumentSite({ assignedTo: 'emp1' }, employees, sites, contratos)).toEqual({
      siteId: '1787241336554',
      siteName: 'Consorcio FSL SpA',
    });

    // 3. Histórico con currentSiteId === 0 -> contrato vigente
    expect(resolveDocumentSite({ assignedTo: 'emp2' }, employees, sites, contratos)).toEqual({
      siteId: '1788954518189',
      siteName: 'Sermisur',
    });

    // 4. Sin sucursal conocida
    expect(resolveDocumentSite({ assignedTo: 'emp3' }, employees, sites, contratos)).toEqual({
      siteId: 'sin_sucursal',
      siteName: 'Sin Sucursal Asignada',
    });
  });

  it('prioriza la sucursal del contrato principal (Indefinido / Obra y Faena / Plazo Fijo) sobre un Part-Time paralelo', () => {
    const sites = [
      { id: 100, name: 'Sucursal Principal' },
      { id: 200, name: 'Instalación Emergencia' },
    ];
    const employees = [{ id: 'emp_dual', currentSiteId: 0 }];
    const contratos = [
      {
        colaboradorId: 'emp_dual',
        sucursalId: '200',
        tipo: 'Part-Time',
        estado: 'vigente' as const,
        fechaInicio: '2026-12-01',
        fechaTermino: '2026-12-31',
      },
      {
        colaboradorId: 'emp_dual',
        sucursalId: '100',
        tipo: 'Obra y Faena',
        estado: 'vigente' as const,
        fechaInicio: '2026-01-01',
      },
    ];

    expect(resolveDocumentSite({ assignedTo: 'emp_dual' }, employees, sites, contratos)).toEqual({
      siteId: '100',
      siteName: 'Sucursal Principal',
    });
  });

  it('arma nombres limpios de archivo ZIP por sucursal, tipo y período', () => {
    expect(buildZipArchiveFileName(['Consorcio FSL SpA', 'Liquidación de Sueldo', '2026-12'])).toBe(
      'Consorcio FSL SpA - Liquidación de Sueldo - 2026-12.zip',
    );
  });
});
