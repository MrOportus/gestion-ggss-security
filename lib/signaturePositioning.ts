/**
 * signaturePositioning.ts
 *
 * Cálculo exacto de las coordenadas (x, y, width, height) en puntos PDF para
 * estampar la firma manuscrita dentro del recuadro posicionado visualmente.
 *
 * Reglas:
 * - Todos los posicionadores visuales interactivos (Asignación Masiva con Firma
 *   Compartida, Contratos V2, Wizard de Documentos y Plantillas de Firma) muestran
 *   un recuadro de 120 × 50 pt donde `posicionX` es el borde izquierdo exacto y
 *   `posicionY` es el borde inferior exacto (origen abajo-izquierda del PDF).
 * - Solo cuando un documento proviene de `TemplatePDFGenerator` con un ancho de
 *   línea explícito mayor al de la firma (ej. `width: 200`), la firma de 120 pt
 *   se centra horizontalmente dentro de ese ancho (`posicionX + (width - 120) / 2`).
 * - Si el documento fue posicionado sobre un PDF representativo con dimensiones
 *   distintas (`pageWidth`/`pageHeight`) al PDF final del lote, las coordenadas
 *   se adaptan proporcionalmente para mantener la ubicación relativa.
 */

export const DEFAULT_SIGNATURE_BOX_WIDTH = 120;
export const DEFAULT_SIGNATURE_BOX_HEIGHT = 50;

export interface SignatureConfigLike {
  posicionX?: number;
  posicionY?: number;
  x?: number;
  y?: number;
  position?: 'left' | 'center' | 'right' | string;
  boxWidth?: number;
  boxHeight?: number;
  width?: number;
  height?: number;
  pageWidth?: number;
  pageHeight?: number;
  targetPageResolved?: number;
}

export interface ResolvedSignatureBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function resolvePdfSignatureBox(
  signatureConfig: SignatureConfigLike | undefined | null,
  pdfWidth: number,
  pdfHeight: number,
): ResolvedSignatureBox {
  const boxW = DEFAULT_SIGNATURE_BOX_WIDTH;
  const boxH = DEFAULT_SIGNATURE_BOX_HEIGHT;

  const rawX =
    signatureConfig?.posicionX !== undefined
      ? Number(signatureConfig.posicionX)
      : signatureConfig?.x !== undefined
      ? Number(signatureConfig.x)
      : undefined;

  const rawY =
    signatureConfig?.posicionY !== undefined
      ? Number(signatureConfig.posicionY)
      : signatureConfig?.y !== undefined
      ? Number(signatureConfig.y)
      : undefined;

  const refPageW = Number(signatureConfig?.pageWidth || 0);
  const refPageH = Number(signatureConfig?.pageHeight || 0);

  let x: number;
  if (rawX !== undefined && !Number.isNaN(rawX)) {
    const explicitContainerWidth =
      signatureConfig?.boxWidth !== undefined
        ? Number(signatureConfig.boxWidth)
        : signatureConfig?.width !== undefined
        ? Number(signatureConfig.width)
        : boxW;

    // Solo centrar cuando el generador explícitamente definió un contenedor más ancho (ej. línea de 200 pt de TemplatePDFGenerator)
    const centeringOffset =
      !Number.isNaN(explicitContainerWidth) && explicitContainerWidth > boxW
        ? (explicitContainerWidth - boxW) / 2
        : 0;

    let resolvedX = rawX + centeringOffset;

    // Si el PDF final del lote tiene distinto ancho al PDF representativo (> 2 pt), escalar manteniendo el centro relativo
    if (refPageW > 0 && Math.abs(pdfWidth - refPageW) > 2) {
      const centerRatioX = (resolvedX + boxW / 2) / refPageW;
      resolvedX = centerRatioX * pdfWidth - boxW / 2;
    }

    x = Math.max(0, Math.min(Math.max(0, pdfWidth - boxW), resolvedX));
  } else {
    x = (pdfWidth - boxW) / 2;
  }

  if (signatureConfig?.position === 'left') {
    x = 50;
  } else if (signatureConfig?.position === 'right') {
    x = Math.max(0, pdfWidth - boxW - 50);
  }

  let y: number;
  if (rawY !== undefined && !Number.isNaN(rawY)) {
    let resolvedY = rawY;
    if (refPageH > 0 && Math.abs(pdfHeight - refPageH) > 2) {
      const centerRatioY = (resolvedY + boxH / 2) / refPageH;
      resolvedY = centerRatioY * pdfHeight - boxH / 2;
    }
    y = Math.max(0, Math.min(Math.max(0, pdfHeight - boxH), resolvedY));
  } else {
    y = 40;
  }

  return { x, y, width: boxW, height: boxH };
}

/**
 * Ajusta la imagen PNG de la firma preservando su relación de aspecto y
 * centrándola exactamente dentro del recuadro destino (x, y, width, height).
 */
export function fitSignatureImageInBox(
  imageWidth: number,
  imageHeight: number,
  box: ResolvedSignatureBox,
): ResolvedSignatureBox {
  if (!imageWidth || !imageHeight || imageWidth <= 0 || imageHeight <= 0) {
    return { ...box };
  }
  const scale = Math.min(box.width / imageWidth, box.height / imageHeight);
  const drawW = imageWidth * scale;
  const drawH = imageHeight * scale;
  return {
    x: box.x + (box.width - drawW) / 2,
    y: box.y + (box.height - drawH) / 2,
    width: drawW,
    height: drawH,
  };
}
