import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export const DEFAULT_PAYMENT_QR_DATA =
  '0002010102110216440384369851170404165220240369851170061661000303698511780825' +
  'HDFC00000015020009776409426460010A0000005240128vyapar.179079719292@hdfcbank2742' +
  '0010A0000005240124STQD632284317942095475795204541153033565802IN5912ZAMZAM FOODS' +
  '6009KOZHIKODE610667357162400524STQD632284317942095475790708369851176304d5c2';

export const DEFAULT_UPI_ID = 'vyapar.179079719292@hdfcbank';

export async function generateQrCodeDataUrl(text: string, size = 200): Promise<string> {
  const trimmed = (text || '').trim();
  if (!trimmed) return '';
  return QRCode.toDataURL(trimmed, {
    width: size,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  });
}

/**
 * Generates an offline PNG data-URL QR code for any configured URL/text so it renders reliably
 * in Electron print windows, browser iframes, html2canvas PDFs, and WhatsApp image exports.
 */
export function useQrCodeDataUrl(text: string | undefined | null, size = 140): string {
  const trimmed = (text || '').trim();
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    if (!trimmed) {
      setDataUrl('');
      return;
    }
    generateQrCodeDataUrl(trimmed, size)
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [trimmed, size]);

  return dataUrl;
}
