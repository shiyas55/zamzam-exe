import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

/**
 * Captures a DOM element at high resolution and downloads it as an A4 or 80mm thermal PDF.
 */
export async function saveElementAsPdf(
  element: HTMLElement,
  filename: string,
  options?: { thermal?: boolean }
): Promise<void> {
  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false,
  });

  const imgData = canvas.toDataURL('image/png');
  const isThermal = Boolean(options?.thermal);

  if (isThermal) {
    const widthMm = 80;
    const marginMm = 2;
    const contentWidthMm = widthMm - marginMm * 2;
    const contentHeightMm = (canvas.height * contentWidthMm) / canvas.width;
    const pageHeightMm = Math.max(80, contentHeightMm + marginMm * 2);

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [widthMm, pageHeightMm],
      compress: true,
    });
    pdf.addImage(imgData, 'PNG', marginMm, marginMm, contentWidthMm, contentHeightMm, undefined, 'FAST');
    pdf.save(filename);
    return;
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const maxW = pageWidth - margin * 2;
  const maxH = pageHeight - margin * 2;

  const imgW = maxW;
  const imgH = (canvas.height * imgW) / canvas.width;

  if (imgH <= maxH) {
    pdf.addImage(imgData, 'PNG', margin, margin, imgW, imgH, undefined, 'FAST');
  } else {
    // Paginate cleanly across A4 pages if long statement
    let heightLeft = imgH;
    let position = margin;
    pdf.addImage(imgData, 'PNG', margin, position, imgW, imgH, undefined, 'FAST');
    heightLeft -= maxH;
    while (heightLeft > 0) {
      position = margin - (imgH - heightLeft);
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', margin, position, imgW, imgH, undefined, 'FAST');
      heightLeft -= maxH;
    }
  }

  pdf.save(filename);
}
