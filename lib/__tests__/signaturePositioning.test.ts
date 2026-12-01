import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIGNATURE_BOX_HEIGHT,
  DEFAULT_SIGNATURE_BOX_WIDTH,
  fitSignatureImageInBox,
  resolvePdfSignatureBox,
} from '../signaturePositioning';

describe('signaturePositioning', () => {
  it('respeta exactamente posicionX y posicionY de Asignación Masiva sin desplazar +40 pt a la derecha', () => {
    // Caso real reportado: Liquidación A4 (594.96 x 841.92), firma ubicada en X=380, Y=94
    const box = resolvePdfSignatureBox(
      {
        posicionX: 380,
        posicionY: 94,
        boxWidth: 120,
        boxHeight: 50,
        pageWidth: 595,
        pageHeight: 842,
      },
      594.96,
      841.92,
    );

    expect(box.x).toBe(380);
    expect(box.y).toBe(94);
    expect(box.width).toBe(DEFAULT_SIGNATURE_BOX_WIDTH);
    expect(box.height).toBe(DEFAULT_SIGNATURE_BOX_HEIGHT);
  });

  it('corrige también documentos ya asignados sin boxWidth explícito (sin sumar +40 pt)', () => {
    const box = resolvePdfSignatureBox(
      {
        posicionX: 380,
        posicionY: 94,
      },
      594.96,
      841.92,
    );

    expect(box.x).toBe(380);
    expect(box.y).toBe(94);
  });

  it('centra la firma de 120 pt únicamente cuando el generador declaró una línea de 200 pt (TemplatePDFGenerator)', () => {
    const box = resolvePdfSignatureBox(
      {
        posicionX: 250,
        posicionY: 120,
        width: 200,
        height: 40,
      },
      612,
      792,
    );

    expect(box.x).toBe(290); // 250 + (200 - 120) / 2
    expect(box.y).toBe(120);
  });

  it('adapta proporcionalmente manteniendo el centro si un archivo del lote tiene un formato de hoja distinto (A4 vs Carta)', () => {
    // Caja centrada en una hoja de 600x800 (x=240 -> centro=300=50%, y=100 -> centro=125)
    const box = resolvePdfSignatureBox(
      {
        posicionX: 240,
        posicionY: 100,
        boxWidth: 120,
        boxHeight: 50,
        pageWidth: 600,
        pageHeight: 800,
      },
      612,
      792,
    );

    // En hoja 612, el centro 50% es 306 -> x = 306 - 60 = 246
    expect(box.x).toBeCloseTo(246, 1);
    expect(box.y).toBeCloseTo((125 / 800) * 792 - 25, 1);
  });

  it('funciona exactamente en Carta, A4 y Oficio/Legal cuando coincide la hoja', () => {
    for (const [w, h] of [
      [612, 792],   // Carta
      [595, 842],   // A4
      [612, 936],   // Oficio Chile
      [612, 1008],  // Legal
    ]) {
      const box = resolvePdfSignatureBox(
        { posicionX: 350, posicionY: 85, boxWidth: 120, boxHeight: 50, pageWidth: w, pageHeight: h },
        w,
        h,
      );
      expect(box.x).toBe(350);
      expect(box.y).toBe(85);
    }
  });

  it('centra la imagen PNG dentro del recuadro manteniendo su proporción', () => {
    const fitted = fitSignatureImageInBox(200, 100, {
      x: 380,
      y: 94,
      width: 120,
      height: 50,
    });

    expect(fitted.width).toBe(100);
    expect(fitted.height).toBe(50);
    expect(fitted.x).toBe(390); // centrado dentro de [380, 500]
    expect(fitted.y).toBe(94);
  });
});
