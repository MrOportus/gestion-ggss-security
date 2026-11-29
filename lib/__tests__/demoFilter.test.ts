import { describe, expect, it } from 'vitest';
import { buildDemoContext, isDemoRecord, isDemoText } from '../demoFilter';

describe('demoFilter', () => {
  it('detecta la palabra demo sin importar mayúsculas ni acentos', () => {
    expect(isDemoText('Condominio demo 1')).toBe(true);
    expect(isDemoText('DEMO FIRMA')).toBe(true);
    expect(isDemoText('demo@aspro.cl')).toBe(true);
    expect(isDemoText('Demóstenes Pérez')).toBe(false);
    expect(isDemoText('Condominio Las Palmas')).toBe(false);
    expect(isDemoText(undefined)).toBe(false);
  });

  const ctx = buildDemoContext(
    [
      { id: 10, name: 'Condominio demo 1' },
      { id: 11, name: 'Condominio Real' },
    ],
    [
      { id: 'u-demo', firstName: 'DEMO', lastNamePaterno: 'FIRMA' },
      { id: 'u-real', firstName: 'Juan', lastNamePaterno: 'Pérez' },
    ],
  );

  it('excluye registros de la sucursal demo (id string o number)', () => {
    expect(isDemoRecord({ siteId: '10' }, ctx)).toBe(true);
    expect(isDemoRecord({ siteId: 10 }, ctx)).toBe(true);
    expect(isDemoRecord({ siteId: 11, siteName: 'Condominio Real' }, ctx)).toBe(false);
  });

  it('excluye registros reportados por un usuario demo', () => {
    expect(isDemoRecord({ siteId: 11, personIds: ['u-demo'] }, ctx)).toBe(true);
    expect(isDemoRecord({ siteId: 11, personNames: ['Demo Firma'] }, ctx)).toBe(true);
    expect(isDemoRecord({ siteId: 11, personIds: ['u-real'], personNames: ['Juan Pérez'] }, ctx)).toBe(false);
  });
});
