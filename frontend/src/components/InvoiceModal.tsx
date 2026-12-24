import React, { useMemo, useRef, useState } from 'react';
import { Order, Customer } from '../types';
import { generateInvoiceMessage, generateInvoiceCaption, computeBillSummary } from '../utils/whatsappUtils';
import { sendInvoiceFileViaBridge, sendWhatsAppTextMessageViaBridge, sendPaymentQrViaBridge, getWhatsAppBridgeQrUrl } from '../utils/whatsappBridgeUtils';
import { printHtmlDocument } from '../utils/printHtml';
import { useSettings } from '../context/SettingsContext';
import { Printer, MessageCircle, X, Check, Receipt, FileText, QrCode, Send, Loader2, Image as ImageIcon, Download } from 'lucide-react';
import { useQrCodeDataUrl } from '../utils/qrCode';
import { saveElementAsPdf } from '../utils/pdfExport';

interface InvoiceModalProps {
  order: Order;
  customer?: Customer | null;
  onClose: () => void;
}

export const InvoiceModal: React.FC<InvoiceModalProps> = ({ order, customer, onClose }) => {
  const invoiceRef = useRef<HTMLDivElement>(null);
  const [applyGst, setApplyGst] = useState(false);
  const [printFormat, setPrintFormat] = useState<'A4' | 'A5_LANDSCAPE' | 'A5' | 'THERMAL'>(() => {
    const saved = localStorage.getItem('zamzam_bill_print_format');
    return saved === 'THERMAL' || saved === 'A5' || saved === 'A5_LANDSCAPE' ? saved : 'A4';
  });
  const [billFontSize, setBillFontSize] = useState<'NORMAL' | 'LARGE' | 'XL'>(() => {
    const saved = localStorage.getItem('zamzam_bill_print_font_size');
    if (saved === 'NORMAL' || saved === 'LARGE' || saved === 'XL') return saved;
    return 'LARGE';
  });
  const { isWhatsAppEnabled, gstNumber, businessPhone, businessName, invoiceQrUrl, settings } = useSettings();
  const qrUrl = (settings?.invoice_qr_url !== undefined ? settings.invoice_qr_url : invoiceQrUrl || '').trim();
  const qrCodeDataUrl = useQrCodeDataUrl(qrUrl, 220);
  const [isSavingPdf, setIsSavingPdf] = useState(false);

  const fp = useMemo(() => {
    if (billFontSize === 'XL') {
      return { thermalBase: 17, thermalTitle: 21, thermalHighlight: 19, thermalFooter: 14, a4Base: 17.5, a5WideBase: 12.5, a5TallBase: 12 };
    }
    if (billFontSize === 'NORMAL') {
      return { thermalBase: 13, thermalTitle: 17, thermalHighlight: 15, thermalFooter: 12, a4Base: 14.5, a5WideBase: 10.5, a5TallBase: 10 };
    }
    return { thermalBase: 15, thermalTitle: 19, thermalHighlight: 17, thermalFooter: 13, a4Base: 16, a5WideBase: 11.5, a5TallBase: 11 };
  }, [billFontSize]);

  const isA5Wide = printFormat === 'A5_LANDSCAPE';
  const isA5Tall = printFormat === 'A5';
  const isA5Any = isA5Wide || isA5Tall;
  const isThermal = printFormat === 'THERMAL';

  const cust = customer || order.customer_details;
  const discountAmt = Math.max(0, Number(order.shop_expense || 0));
  const rawItemsTotal = order.items && order.items.length > 0
    ? order.items.reduce((sum, it) => sum + Number(it.subtotal || 0), 0)
    : Number(order.total_amount || 0) + discountAmt;
  const netBillTotal = Number(order.total_amount || Math.max(0, rawItemsTotal - discountAmt));
  const gstAmount = applyGst ? netBillTotal * 0.05 : 0;
  const finalTotal = netBillTotal + gstAmount;

  // Exact previous due prior to this order (preserve signed advance credits too)
  const prevCredit =
    order.previous_balance !== undefined && order.previous_balance !== null
      ? Number(order.previous_balance)
      : cust?.current_balance
      ? Number(cust.current_balance) - netBillTotal
      : 0;

  const paidCash = Math.max(0, Number(order.paid_cash || 0));
  const paidGpay = Math.max(0, Number(order.paid_gpay || 0));
  const summary = computeBillSummary({
    billTotal: finalTotal,
    discount: discountAmt,
    gst: gstAmount,
    prevDue: prevCredit,
    cashPaid: paidCash,
    gpayPaid: paidGpay,
    paidAmount: order.paid_amount || 0,
  });
  const totalAccountDue = summary.netAccountDue;

  const storeName = businessName || settings?.business_name || 'Zamzam Foods Wholesale';
  const storePhone = businessPhone || settings?.phone_number || '+91 98470 12345';
  const storeGst = gstNumber || settings?.gst_number || '';
  const storeAddress = settings?.address || 'Main Road, Pandikkad, Malappuram, Kerala';
  const storeEmail = settings?.email || 'info@zamzamfoods.com';
  const storeUpi = settings?.upi_id || '';
  const storeFooterNotes = settings?.invoice_footer_notes || 'Thank you for your business. Fresh Kubbus & Romali rotis delivered daily.';

  const handleSavePdf = async () => {
    if (!invoiceRef.current || isSavingPdf) return;
    try {
      setIsSavingPdf(true);
      const pdfFmt = isThermal ? 'thermal' : isA5Wide ? 'a5-landscape' : isA5Tall ? 'a5' : 'a4';
      await saveElementAsPdf(invoiceRef.current, `Invoice_${order.order_number}_${printFormat}.pdf`, {
        format: pdfFmt,
      });
    } catch (err) {
      console.error('Failed to save invoice PDF:', err);
      alert('Failed to save PDF. Please try Print -> Save as PDF.');
    } finally {
      setIsSavingPdf(false);
    }
  };

  const handlePrint = () => {
    if (!invoiceRef.current) {
      window.print();
      return;
    }

    const invoiceHtml = invoiceRef.current.innerHTML;
    const basePx = isThermal ? fp.thermalBase : isA5Wide ? fp.a5WideBase : isA5Tall ? fp.a5TallBase : fp.a4Base;
    const pageSize = isThermal ? '80mm auto' : isA5Wide ? 'A5 landscape' : isA5Tall ? 'A5 portrait' : 'A4 portrait';
    const bodyPadding = isThermal ? '1.5mm 2mm' : isA5Wide ? '3.5mm 5mm' : isA5Tall ? '3.5mm 5mm' : '4mm 5.5mm';
    const sheetMinHeight = isA5Wide ? '132mm' : isA5Tall ? '192mm' : '276mm';

    const fullHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Invoice #${order.order_number}</title>
          <style>
            @page {
              size: ${pageSize};
              margin: 0;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            html {
              font-size: ${basePx}px;
            }
            html, body {
              margin: 0;
              padding: ${bodyPadding};
              background: #ffffff;
              color: ${isThermal ? '#000000' : '#0f172a'};
              font-family: ${isThermal ? "'Segoe UI', Arial, Helvetica, sans-serif" : "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"};
              font-size: ${basePx}px;
              font-weight: ${isThermal ? '600' : '400'};
              font-variant-numeric: tabular-nums;
              line-height: 1.32;
              width: ${isThermal ? '76mm' : '100%'};
            }
            .invoice-printable-wrapper {
              padding: 0 !important;
              margin: 0 !important;
              width: 100% !important;
            }
            .invoice-sheet-frame {
              min-height: ${sheetMinHeight} !important;
              padding: ${isA5Any ? '2.5mm 3.5mm' : '3.5mm 4.5mm'} !important;
            }
            table {
              width: 100%;
              border-collapse: collapse;
            }
            img {
              max-width: 100%;
              height: auto;
            }
            .invoice-non-printable {
              display: none !important;
            }
          </style>
        </head>
        <body>
          ${invoiceHtml}
        </body>
      </html>
    `;

    void printHtmlDocument(fullHtml, 'invoice-print-frame');
  };

  const [isSendingWhatsAppFile, setIsSendingWhatsAppFile] = useState(false);
  const [whatsAppFileStatus, setWhatsAppFileStatus] = useState<string | null>(null);

  const handleBridgeError = (msg: string) => {
    if (/not linked|not reachable|not connected/i.test(msg)) {
      const openQr = window.confirm(
        `${msg}\n\nWould you like to open the WhatsApp QR Code page on your laptop now to connect?`
      );
      if (openQr) {
        window.open(getWhatsAppBridgeQrUrl(), '_blank');
      }
    } else {
      alert(msg);
    }
  };

  const getStoreOverride = () => ({
    businessName: storeName,
    businessPhone: storePhone,
    gstNumber: storeGst,
    address: storeAddress,
    upiId: storeUpi,
    email: storeEmail,
  });

  const handleWhatsAppShare = async () => {
    const custName = customer?.name || order.customer_details?.name || 'Valued Customer';
    const custPhone = customer?.phone || order.customer_details?.phone;
    if (!custPhone) {
      alert('This customer does not have a phone number entered.');
      return;
    }
    const items = (order.items || []).map((it) => ({
      name: it.product_details?.name || 'Product',
      quantity: it.quantity,
      unitPrice: it.unit_price,
      subtotal: it.subtotal,
    }));

    const message = generateInvoiceMessage({
      customerName: custName,
      orderNumber: order.order_number,
      date: order.order_date,
      items,
      totalAmount: summary.billTotal.toFixed(2),
      discountAmount: summary.discount > 0 ? summary.discount.toFixed(2) : undefined,
      gstAmount: applyGst ? gstAmount.toFixed(2) : undefined,
      paidCash: summary.cashPaid > 0 ? summary.cashPaid.toFixed(2) : undefined,
      paidGpay: summary.gpayPaid > 0 ? summary.gpayPaid.toFixed(2) : undefined,
      paidAmount: summary.totalPaid > 0 ? summary.totalPaid.toFixed(2) : undefined,
      outstandingBalance: summary.prevDue > 0 ? summary.prevDue.toFixed(2) : undefined,
      businessOverride: getStoreOverride(),
    });

    setIsSendingWhatsAppFile(true);
    setWhatsAppFileStatus('Sending Text Bill...');
    try {
      const res = await sendWhatsAppTextMessageViaBridge({ phone: custPhone, message });
      if (res.success) {
        setWhatsAppFileStatus('Text Sent');
        setTimeout(() => setWhatsAppFileStatus(null), 4000);
      } else {
        setWhatsAppFileStatus(null);
        handleBridgeError(res.error || 'Failed to send WhatsApp text bill.');
      }
    } catch (err: unknown) {
      setWhatsAppFileStatus(null);
      alert('Failed to send WhatsApp text bill: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsSendingWhatsAppFile(false);
    }
  };

  const handleWhatsAppSendQr = async () => {
    const custName = customer?.name || order.customer_details?.name || 'Valued Customer';
    const custPhone = customer?.phone || order.customer_details?.phone;
    if (!custPhone) {
      alert('This customer does not have a phone number entered.');
      return;
    }
    setIsSendingWhatsAppFile(true);
    setWhatsAppFileStatus('Sending Payment QR...');
    try {
      const res = await sendPaymentQrViaBridge({
        phone: custPhone,
        qrData: qrUrl,
        upiId: storeUpi,
        customerName: custName,
        dueAmount: totalAccountDue,
        orderNumber: order.order_number,
      });
      if (res.success) {
        setWhatsAppFileStatus('QR Sent');
        setTimeout(() => setWhatsAppFileStatus(null), 4000);
      } else {
        setWhatsAppFileStatus(null);
        handleBridgeError(res.error || 'Failed to send Payment QR.');
      }
    } catch (err: unknown) {
      setWhatsAppFileStatus(null);
      alert('Failed to send Payment QR: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsSendingWhatsAppFile(false);
    }
  };

  const handleWhatsAppSendFile = async (format: 'PDF' | 'IMAGE' = 'PDF') => {
    const custName = customer?.name || order.customer_details?.name || 'Valued Customer';
    const custPhone = customer?.phone || order.customer_details?.phone;
    if (!custPhone) {
      alert('This customer does not have a phone number entered.');
      return;
    }
    if (!invoiceRef.current) return;

    setIsSendingWhatsAppFile(true);
    setWhatsAppFileStatus(`Sending ${format} Bill...`);

    try {
      const caption = generateInvoiceCaption({
        customerName: custName,
        orderNumber: order.order_number,
        date: order.order_date,
        totalAmount: summary.billTotal.toFixed(2),
        discountAmount: summary.discount > 0 ? summary.discount.toFixed(2) : undefined,
        gstAmount: applyGst ? gstAmount.toFixed(2) : undefined,
        paidCash: summary.cashPaid > 0 ? summary.cashPaid.toFixed(2) : undefined,
        paidGpay: summary.gpayPaid > 0 ? summary.gpayPaid.toFixed(2) : undefined,
        paidAmount: summary.totalPaid > 0 ? summary.totalPaid.toFixed(2) : undefined,
        outstandingBalance: summary.prevDue > 0 ? summary.prevDue.toFixed(2) : undefined,
        businessOverride: getStoreOverride(),
      });

      const res = await sendInvoiceFileViaBridge({
        phone: custPhone,
        element: invoiceRef.current,
        orderNumber: order.order_number,
        format,
        caption,
      });

      if (res.success) {
        setWhatsAppFileStatus(`${format} Sent`);
        setTimeout(() => setWhatsAppFileStatus(null), 4000);
      } else {
        setWhatsAppFileStatus(null);
        handleBridgeError(res.error || 'Failed to send WhatsApp bill.');
      }
    } catch (err: unknown) {
      setWhatsAppFileStatus(null);
      const errMsg = err instanceof Error ? err.message : String(err);
      alert('Failed to send WhatsApp bill file: ' + errMsg);
    } finally {
      setIsSendingWhatsAppFile(false);
    }
  };

  return (
    <div
      className="invoice-modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        overflowY: 'auto',
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'flex-start',
        padding: '1.25rem 0.75rem',
        boxSizing: 'border-box',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <style>{`
        @media print {
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            overflow: visible !important;
            height: auto !important;
          }

          /* Hide all app contents outside the invoice modal */
          #root > *:not(.invoice-modal-overlay),
          .manager-sidebar,
          .manager-topbar,
          .sidebar,
          header,
          nav,
          aside,
          .invoice-non-printable,
          .btn,
          button {
            display: none !important;
          }

          .invoice-modal-overlay {
            position: static !important;
            inset: auto !important;
            background: transparent !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
            overflow: visible !important;
          }

          .invoice-modal-overlay .card {
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            overflow: visible !important;
          }

          .invoice-printable-wrapper {
            position: static !important;
            width: 100% !important;
            margin: 0 auto !important;
            padding: ${printFormat === 'THERMAL' ? '2mm' : '8mm'} !important;
            box-shadow: none !important;
            border: none !important;
            background: #ffffff !important;
            color: #000000 !important;
            display: block !important;
            page-break-inside: avoid;
          }

          .thermal-mode {
            width: 74mm !important;
            max-width: 74mm !important;
            padding: 2mm !important;
            margin: 0 auto !important;
            font-size: ${fp.thermalBase}px !important;
            color: #000000 !important;
          }
        }
      `}</style>

      {/* Main Card Container */}
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: isThermal ? '460px' : isA5Tall ? '600px' : '840px',
          background: '#ffffff',
          borderRadius: '8px',
          border: '1px solid #cbd5e1',
          boxShadow: 'var(--shadow-md)',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {/* Top Operational Bar (Hidden during Print) */}
        <div
          className="invoice-non-printable"
          style={{
            background: '#0f172a',
            color: '#ffffff',
            padding: '0.75rem 1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            borderBottom: '1px solid #1e293b',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <span style={{ fontWeight: 800, fontSize: '0.95rem', color: '#ffffff', letterSpacing: '-0.01em' }}>
              ORDER #{order.order_number}
            </span>
            <span
              style={{
                fontSize: '0.68rem',
                fontWeight: 800,
                backgroundColor: '#991b1b',
                color: '#ffffff',
                padding: '0.12rem 0.45rem',
                borderRadius: '4px',
                textTransform: 'uppercase',
              }}
            >
              {order.status}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {/* Format Toggle: A4, A5 Wide (Half-A4), A5 Tall, and 80mm POS */}
            <div
              style={{
                display: 'inline-flex',
                background: '#1e293b',
                borderRadius: '4px',
                padding: '2px',
                border: '1px solid #334155',
              }}
            >
              {([
                { key: 'A4', label: 'A4 Full', icon: 'file' },
                { key: 'A5_LANDSCAPE', label: 'A5 Wide', icon: 'file' },
                { key: 'A5', label: 'A5 Tall', icon: 'file' },
                { key: 'THERMAL', label: '80mm POS', icon: 'receipt' },
              ] as const).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setPrintFormat(opt.key);
                    localStorage.setItem('zamzam_bill_print_format', opt.key);
                  }}
                  style={{
                    padding: '0.25rem 0.52rem',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    background: printFormat === opt.key ? '#b91c1c' : 'transparent',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '3px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                  }}
                >
                  {opt.icon === 'receipt' ? <Receipt size={12} /> : <FileText size={12} />}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>

            {/* Print Font Size Selector */}
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                background: '#1e293b',
                borderRadius: '4px',
                padding: '2px',
                border: '1px solid #334155',
                gap: '2px',
              }}
              title="Bill print text size"
            >
              {(['NORMAL', 'LARGE', 'XL'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => {
                    setBillFontSize(sz);
                    localStorage.setItem('zamzam_bill_print_font_size', sz);
                  }}
                  style={{
                    padding: '0.22rem 0.45rem',
                    fontSize: '0.7rem',
                    fontWeight: 800,
                    background: billFontSize === sz ? '#0284c7' : 'transparent',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '3px',
                    cursor: 'pointer',
                  }}
                >
                  {sz === 'NORMAL' ? 'A-' : sz === 'LARGE' ? 'A+' : 'A++'}
                </button>
              ))}
            </div>

            {/* GST Checkbox */}
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.75rem',
                fontWeight: 600,
                color: '#cbd5e1',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={applyGst}
                onChange={(e) => setApplyGst(e.target.checked)}
                style={{ accentColor: '#b91c1c', cursor: 'pointer' }}
              />
              <span>5% GST</span>
            </label>

            {isWhatsAppEnabled && (
              <>
                <button
                  type="button"
                  disabled={isSendingWhatsAppFile}
                  onClick={() => handleWhatsAppSendFile('IMAGE')}
                  title="Send Bill Image directly to customer WhatsApp (Default)"
                  style={{
                    padding: '0.35rem 0.75rem',
                    background: '#dc2626',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '4px',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    cursor: isSendingWhatsAppFile ? 'wait' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    opacity: isSendingWhatsAppFile ? 0.7 : 1,
                  }}
                >
                  {isSendingWhatsAppFile ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
                  <span>Send Image (Default)</span>
                </button>

                <button
                  type="button"
                  disabled={isSendingWhatsAppFile}
                  onClick={() => handleWhatsAppSendFile('PDF')}
                  title="Send PDF Bill directly to customer WhatsApp"
                  style={{
                    padding: '0.35rem 0.65rem',
                    background: '#ffffff',
                    color: '#b91c1c',
                    border: '1px solid #fca5a5',
                    borderRadius: '4px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: isSendingWhatsAppFile ? 'wait' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    opacity: isSendingWhatsAppFile ? 0.7 : 1,
                  }}
                >
                  <FileText size={13} />
                  <span>Send PDF</span>
                </button>

                <button
                  type="button"
                  disabled={isSendingWhatsAppFile}
                  onClick={handleWhatsAppSendQr}
                  title="Send Payment QR image directly to customer WhatsApp"
                  style={{
                    padding: '0.35rem 0.65rem',
                    background: '#1e3a8a',
                    color: '#ffffff',
                    border: '1px solid #3b82f6',
                    borderRadius: '4px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: isSendingWhatsAppFile ? 'wait' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    opacity: isSendingWhatsAppFile ? 0.7 : 1,
                  }}
                >
                  <QrCode size={13} />
                  <span>Send QR</span>
                </button>

                <button
                  type="button"
                  disabled={isSendingWhatsAppFile}
                  onClick={handleWhatsAppShare}
                  title="Send Text Only bill summary directly via WhatsApp"
                  style={{
                    padding: '0.35rem 0.65rem',
                    background: '#ffffff',
                    color: '#b91c1c',
                    border: '1px solid #fca5a5',
                    borderRadius: '4px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: isSendingWhatsAppFile ? 'wait' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    opacity: isSendingWhatsAppFile ? 0.7 : 1,
                  }}
                >
                  <MessageCircle size={12} />
                  <span>Text Only</span>
                </button>

                {whatsAppFileStatus && (
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      color: '#b91c1c',
                      background: '#fef2f2',
                      border: '1px solid #fca5a5',
                      padding: '2px 8px',
                      borderRadius: '12px',
                    }}
                  >
                    {whatsAppFileStatus}
                  </span>
                )}
              </>
            )}

            <button
              type="button"
              onClick={handleSavePdf}
              disabled={isSavingPdf}
              style={{
                padding: '0.35rem 0.7rem',
                background: '#0f766e',
                color: '#ffffff',
                border: 'none',
                borderRadius: '4px',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: isSavingPdf ? 'wait' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                opacity: isSavingPdf ? 0.7 : 1,
              }}
              title="Download Invoice as PDF"
            >
              {isSavingPdf ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              <span>{isSavingPdf ? 'Saving...' : 'Save PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              style={{
                padding: '0.35rem 0.75rem',
                background: '#b91c1c',
                color: '#ffffff',
                border: 'none',
                borderRadius: '4px',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              <Printer size={13} />
              <span>Print</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#94a3b8',
                cursor: 'pointer',
                padding: '4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="Close modal"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* ==================================================================== */}
        {/* PRINTABLE CONTENT AREA                                               */}
        {/* ==================================================================== */}
        <div
          ref={invoiceRef}
          className={`invoice-printable-wrapper ${isThermal ? 'thermal-mode' : isA5Wide ? 'a5-wide-mode' : isA5Tall ? 'a5-tall-mode' : 'a4-mode'}`}
          style={{
            padding: isThermal ? '0.85rem' : isA5Any ? '0.5rem 0.6rem' : '0.7rem 0.85rem',
            backgroundColor: '#ffffff',
            color: isThermal ? '#000000' : '#0f172a',
            fontFamily: isThermal ? "'Segoe UI', Arial, Helvetica, sans-serif" : 'system-ui, -apple-system, sans-serif',
            fontSize: `${isThermal ? fp.thermalBase : isA5Wide ? fp.a5WideBase : isA5Tall ? fp.a5TallBase : fp.a4Base}px`,
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1.32,
          }}
        >
          {printFormat === 'THERMAL' ? (
            /* ─────────────────────────────────────────────────────────────
               FORMAT 1: 80mm THERMAL POS RECEIPT LAYOUT
            ───────────────────────────────────────────────────────────── */
            <div style={{ maxWidth: '340px', margin: '0 auto', fontSize: `${fp.thermalBase}px`, lineHeight: 1.38, color: '#000000', fontWeight: 600 }}>
              {/* Header */}
              <div style={{ textAlign: 'center', paddingBottom: '0.65rem', borderBottom: '1.5px dashed #000000' }}>
                <img
                  src="/app-icon.png"
                  alt="Store Logo"
                  style={{ width: '44px', height: '44px', objectFit: 'contain', margin: '0 auto 0.35rem', display: 'block' }}
                  onError={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
                <div style={{ fontWeight: 900, fontSize: `${fp.thermalTitle}px`, letterSpacing: '0.02em', textTransform: 'uppercase' }}>
                  {storeName}
                </div>
                <div style={{ fontSize: `${fp.thermalFooter}px`, fontWeight: 700, color: '#000000', marginTop: '3px' }}>
                  {storeAddress}
                </div>
                <div style={{ fontSize: `${fp.thermalBase}px`, fontWeight: 800, marginTop: '3px' }}>
                  Ph: {storePhone}
                </div>
                {storeGst && (
                  <div style={{ fontSize: `${fp.thermalBase}px`, fontWeight: 800, marginTop: '2px' }}>
                    GSTIN: {storeGst}
                  </div>
                )}
                <div style={{ fontWeight: 900, fontSize: `${fp.thermalBase + 1}px`, marginTop: '0.5rem', borderTop: '1.5px solid #000000', paddingTop: '0.35rem' }}>
                  TAX INVOICE / POS RECEIPT
                </div>
              </div>

              {/* Order & Customer Metadata */}
              <div style={{ padding: '0.5rem 0', borderBottom: '1.5px dashed #000000', fontSize: `${fp.thermalBase}px`, fontWeight: 700 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '4px' }}>
                  <span>Bill: <strong>#{order.order_number}</strong></span>
                  <span>{order.order_date}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '3px', fontSize: `${fp.thermalBase + 1}px` }}>
                  <span>Shop: <strong>{cust?.name || 'Customer'}</strong></span>
                </div>
                {cust?.phone && <div>Phone: {cust.phone}</div>}
                {order.route_details?.name && <div>Route: {order.route_details.name}</div>}
                {order.driver_name && <div>Driver: {order.driver_name}</div>}
              </div>

              {/* Itemized Table */}
              <div style={{ padding: '0.5rem 0', borderBottom: '1.5px dashed #000000' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, borderBottom: '1.5px solid #000000', paddingBottom: '4px', fontSize: `${fp.thermalBase}px` }}>
                  <span style={{ width: '43%' }}>Item</span>
                  <span style={{ width: '15%', textAlign: 'right' }}>Qty</span>
                  <span style={{ width: '20%', textAlign: 'right' }}>Rate</span>
                  <span style={{ width: '22%', textAlign: 'right' }}>Total</span>
                </div>
                {order.items.map((it) => (
                  <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: `${fp.thermalBase}px`, fontWeight: 700 }}>
                    <span style={{ width: '43%', fontWeight: 800 }}>{it.product_details?.name || 'Item'}</span>
                    <span style={{ width: '15%', textAlign: 'right', fontWeight: 800 }}>{it.quantity}</span>
                    <span style={{ width: '20%', textAlign: 'right' }}>₹{Number(it.unit_price).toFixed(0)}</span>
                    <span style={{ width: '22%', textAlign: 'right', fontWeight: 900 }}>₹{Number(it.subtotal).toFixed(0)}</span>
                  </div>
                ))}
              </div>

              {/* Totals Breakdown */}
              <div style={{ padding: '0.5rem 0', borderBottom: '1.5px dashed #000000', fontSize: `${fp.thermalBase}px`, fontWeight: 700 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Subtotal:</span>
                  <span>₹{rawItemsTotal.toFixed(2)}</span>
                </div>
                {summary.discount > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Discount / Exp:</span>
                    <span>-₹{summary.discount.toFixed(2)}</span>
                  </div>
                )}
                {applyGst && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>GST (5%):</span>
                    <span>₹{gstAmount.toFixed(2)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: `${fp.thermalHighlight}px`, marginTop: '4px' }}>
                  <span>CURRENT BILL:</span>
                  <span>₹{summary.billTotal.toFixed(2)}</span>
                </div>
                {summary.prevDue !== 0 && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', fontWeight: 800 }}>
                      <span>{summary.prevDue < 0 ? 'Previous Advance:' : 'Previous Due:'}</span>
                      <span>{summary.prevDue < 0 ? `-₹${Math.abs(summary.prevDue).toFixed(2)}` : `₹${summary.prevDue.toFixed(2)}`}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, marginTop: '3px' }}>
                      <span>{summary.prevDue < 0 ? 'Net After Advance:' : 'Bill + Pre Due:'}</span>
                      <span>₹{summary.billPlusPreDue.toFixed(2)}</span>
                    </div>
                  </>
                )}
                {summary.cashPaid > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '3px' }}>
                    <span>Cash Paid:</span>
                    <span>-₹{summary.cashPaid.toFixed(2)}</span>
                  </div>
                )}
                {summary.gpayPaid > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '3px' }}>
                    <span>GPay / UPI Paid:</span>
                    <span>-₹{summary.gpayPaid.toFixed(2)}</span>
                  </div>
                )}
                {summary.totalPaid > 0 && summary.cashPaid === 0 && summary.gpayPaid === 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '3px' }}>
                    <span>Paid Amount:</span>
                    <span>-₹{summary.totalPaid.toFixed(2)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: `${fp.thermalHighlight + 1}px`, marginTop: '5px', borderTop: '1.5px solid #000000', paddingTop: '5px' }}>
                  <span>NET ACCOUNT DUE:</span>
                  <span>₹{totalAccountDue.toFixed(2)}</span>
                </div>
              </div>

              {/* Thermal Footer */}
              <div style={{ textAlign: 'center', paddingTop: '0.65rem', fontSize: `${fp.thermalFooter}px`, fontWeight: 700, color: '#000000' }}>
                {qrCodeDataUrl && (
                  <div style={{ margin: '0.6rem auto', textAlign: 'center' }}>
                    <img
                      src={qrCodeDataUrl}
                      alt="Scan & Pay QR"
                      style={{ width: '132px', height: '132px', display: 'block', margin: '0 auto', border: '1.5px solid #000000', padding: '4px', background: '#ffffff' }}
                    />
                    <div style={{ fontSize: `${Math.max(12, fp.thermalFooter)}px`, fontWeight: 900, marginTop: '4px' }}>
                      Scan &amp; Pay
                    </div>
                  </div>
                )}
                {storeUpi && <div>UPI: <strong>{storeUpi}</strong></div>}
                <div style={{ marginTop: '4px' }}>{storeFooterNotes}</div>
                <div style={{ marginTop: '6px', fontWeight: 900 }}>* Thank You — Visit Again *</div>
              </div>
            </div>
          ) : (
            /* ─────────────────────────────────────────────────────────────
               FORMAT 2: FULL-PAGE FRAMED A4 / A5 TAX INVOICE
            ───────────────────────────────────────────────────────────── */
            <div
              className="invoice-sheet-frame"
              style={{
                display: 'flex',
                flexDirection: 'column',
                minHeight: isA5Wide ? '470px' : isA5Tall ? '670px' : '900px',
                border: '1.5px solid #94a3b8',
                borderRadius: '4px',
                padding: isA5Any ? '0.55rem 0.7rem' : '0.85rem 1rem',
                background: '#ffffff',
              }}
            >
              {/* Header with Store Identity, Logo & GSTIN */}
              <div
                style={{
                  borderBottom: '2px solid #b91c1c',
                  paddingBottom: isA5Any ? '0.4rem' : '0.65rem',
                  marginBottom: isA5Any ? '0.45rem' : '0.7rem',
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: isA5Any ? '0.45rem' : '0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: isA5Any ? '0.5rem' : '0.75rem', flex: '1 1 0%', minWidth: 0 }}>
                    <img
                      src="/app-icon.png"
                      alt="Store Logo"
                      style={{
                        width: isA5Any ? '40px' : '50px',
                        height: isA5Any ? '40px' : '50px',
                        objectFit: 'cover',
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        flexShrink: 0,
                      }}
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.display = 'none';
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <h2 style={{ margin: 0, fontSize: isA5Any ? '1.15rem' : '1.4rem', fontWeight: 900, color: '#b91c1c', textTransform: 'uppercase', lineHeight: 1.12 }}>
                        {storeName}
                      </h2>
                      <div style={{ fontSize: isA5Any ? '0.74rem' : '0.8rem', fontWeight: 600, color: '#334155', marginTop: '2px' }}>
                        {storeAddress}
                      </div>
                      <div style={{ fontSize: isA5Any ? '0.7rem' : '0.76rem', color: '#475569', marginTop: '2px' }}>
                        Ph: <strong>{storePhone}</strong>{storeEmail ? ` | ${storeEmail}` : ''}
                      </div>
                      {storeGst && (
                        <div style={{ fontSize: isA5Any ? '0.74rem' : '0.8rem', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>
                          GSTIN: <span style={{ color: '#b91c1c', fontFamily: 'monospace' }}>{storeGst}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right', flexShrink: 0, whiteSpace: 'nowrap' }}>
                    <div style={{ fontSize: isA5Any ? '1.1rem' : '1.32rem', fontWeight: 900, color: '#0f172a', lineHeight: 1.12 }}>
                      TAX INVOICE
                    </div>
                    <div style={{ fontSize: isA5Any ? '0.76rem' : '0.82rem', fontWeight: 700, color: '#b91c1c', marginTop: '2px' }}>
                      No: <span style={{ fontFamily: 'monospace' }}>#{order.order_number}</span>
                    </div>
                    <div style={{ fontSize: isA5Any ? '0.72rem' : '0.78rem', color: '#475569', marginTop: '2px' }}>
                      Date: <strong>{order.order_date}</strong>
                    </div>
                    {order.route_details?.name && (
                      <div style={{ fontSize: isA5Any ? '0.72rem' : '0.78rem', color: '#475569' }}>
                        Route: <strong>{order.route_details.name}</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Billed To (Customer Details) & Dispatch Details */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto',
                  gap: isA5Any ? '0.45rem' : '0.8rem',
                  padding: isA5Any ? '0.4rem 0.55rem' : '0.55rem 0.8rem',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  marginBottom: isA5Any ? '0.45rem' : '0.7rem',
                  fontSize: isA5Any ? '0.76rem' : '0.82rem',
                  flexShrink: 0,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <span style={{ fontSize: '0.66rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', display: 'block', marginBottom: '2px' }}>
                    BILLED TO (CUSTOMER):
                  </span>
                  <div style={{ fontSize: isA5Any ? '0.94rem' : '1.02rem', fontWeight: 800, color: '#0f172a' }}>
                    {cust?.name || 'Customer'}
                  </div>
                  {cust?.owner_name && <div>Contact: <strong>{cust.owner_name}</strong></div>}
                  {cust?.phone && <div>Phone: <strong>{cust.phone}</strong></div>}
                  {cust?.address && <div>Address: {cust.address}</div>}
                </div>

                <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <span style={{ fontSize: '0.66rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', display: 'block', marginBottom: '2px' }}>
                    DISPATCH &amp; PAYMENT STATUS:
                  </span>
                  <div>Order: <strong style={{ fontFamily: 'monospace' }}>#{order.order_number}</strong></div>
                  <div>Status: <strong style={{ color: '#b91c1c' }}>{order.status}</strong></div>
                  {order.driver_name && <div>Driver: <strong>{order.driver_name}</strong></div>}
                  <div>Created: {new Date(order.created_at).toLocaleDateString()}</div>
                </div>
              </div>

              {/* Products Table (stretches to fill remaining page height cleanly!) */}
              <div
                style={{
                  flex: '1 1 auto',
                  display: 'flex',
                  flexDirection: 'column',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  overflow: 'hidden',
                  marginBottom: isA5Any ? '0.45rem' : '0.7rem',
                }}
              >
                <table className="data-table" style={{ width: '100%', fontSize: isA5Any ? '0.78rem' : '0.84rem', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                      <th style={{ padding: isA5Any ? '0.3rem 0.4rem' : '0.45rem 0.55rem', textAlign: 'center', width: '32px' }}>#</th>
                      <th style={{ padding: isA5Any ? '0.3rem 0.4rem' : '0.45rem 0.55rem', textAlign: 'left' }}>Item Description</th>
                      <th style={{ padding: isA5Any ? '0.3rem 0.4rem' : '0.45rem 0.55rem', textAlign: 'right', width: isA5Any ? '58px' : '74px', whiteSpace: 'nowrap' }}>Qty</th>
                      <th style={{ padding: isA5Any ? '0.3rem 0.4rem' : '0.45rem 0.55rem', textAlign: 'right', width: isA5Any ? '76px' : '96px', whiteSpace: 'nowrap' }}>Rate (₹)</th>
                      <th style={{ padding: isA5Any ? '0.3rem 0.4rem' : '0.45rem 0.55rem', textAlign: 'right', width: isA5Any ? '86px' : '108px', whiteSpace: 'nowrap' }}>Total (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.items.map((item, idx) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                        <td style={{ padding: isA5Any ? '0.32rem 0.4rem' : '0.48rem 0.55rem', textAlign: 'center', color: '#64748b', fontFamily: 'monospace' }}>
                          {idx + 1}
                        </td>
                        <td style={{ padding: isA5Any ? '0.32rem 0.4rem' : '0.48rem 0.55rem' }}>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>
                            {item.product_details?.name || 'Product'}
                          </div>
                          {item.product_details?.packet_size && (
                            <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                              Pack: {item.product_details.packet_size}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: isA5Any ? '0.32rem 0.4rem' : '0.48rem 0.55rem', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                          {item.quantity}
                        </td>
                        <td style={{ padding: isA5Any ? '0.32rem 0.4rem' : '0.48rem 0.55rem', textAlign: 'right', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                          ₹{Number(item.unit_price).toFixed(2)}
                        </td>
                        <td style={{ padding: isA5Any ? '0.32rem 0.4rem' : '0.48rem 0.55rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, whiteSpace: 'nowrap' }}>
                          ₹{Number(item.subtotal).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ flex: 1, minHeight: isA5Any ? '8px' : '16px', background: '#ffffff' }} />
              </div>

              {/* Anchored Bottom Section: Summary + QR + Footer Notes + Signatures */}
              <div style={{ marginTop: 'auto', flexShrink: 0 }}>
                {/* Financial Summary & Outstanding Ledger Section */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: isA5Any ? '0.5rem' : '0.85rem',
                    alignItems: 'stretch',
                  }}
                >
                  {/* Payment & Terms Note */}
                  <div style={{ fontSize: isA5Any ? '0.72rem' : '0.78rem', color: '#475569', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                    <div
                      style={{
                        padding: isA5Any ? '0.42rem 0.55rem' : '0.6rem 0.75rem',
                        background: '#f8fafc',
                        borderRadius: '4px',
                        border: '1px solid #cbd5e1',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: isA5Any ? '0.4rem' : '0.65rem',
                        flex: 1,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, textTransform: 'uppercase', color: '#0f172a', marginBottom: '2px', fontSize: '0.72rem' }}>
                          Payment Methods &amp; Terms:
                        </div>
                        <div>Cash on Delivery or UPI to driver.</div>
                        {storeUpi && (
                          <div style={{ marginTop: '3px', fontWeight: 700, color: '#0f172a' }}>
                            UPI / VPA:<br />
                            <span style={{ fontFamily: 'monospace', color: '#b91c1c', fontSize: '0.92em' }}>{storeUpi}</span>
                          </div>
                        )}
                      </div>
                      {qrCodeDataUrl && (
                        <div style={{ textAlign: 'center', flexShrink: 0 }}>
                          <img
                            src={qrCodeDataUrl}
                            alt="Scan & Pay QR"
                            style={{ width: isA5Any ? '76px' : '106px', height: isA5Any ? '76px' : '106px', display: 'block', border: '1px solid #cbd5e1', borderRadius: '5px', background: '#ffffff', padding: '3px' }}
                          />
                          <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>Scan &amp; Pay</div>
                        </div>
                      )}
                    </div>
                    <div style={{ fontSize: isA5Any ? '0.66rem' : '0.72rem', color: '#64748b', marginTop: '0.28rem', fontStyle: 'italic' }}>
                      * Verified against live wholesale distribution credit ledger.
                    </div>
                  </div>

                  {/* Calculation Table */}
                  <div
                    style={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      borderRadius: '4px',
                      padding: isA5Any ? '0.45rem 0.6rem' : '0.65rem 0.85rem',
                      fontSize: isA5Any ? '0.76rem' : '0.84rem',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '0.22rem', gap: '8px' }}>
                        <span style={{ color: '#475569' }}>Invoice Subtotal:</span>
                        <span style={{ fontFamily: 'monospace', fontWeight: 700, whiteSpace: 'nowrap' }}>₹{rawItemsTotal.toFixed(2)}</span>
                      </div>
                      {summary.discount > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '0.22rem', gap: '8px' }}>
                          <span style={{ color: '#475569' }}>Discount / Expense:</span>
                          <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#b91c1c', whiteSpace: 'nowrap' }}>-₹{summary.discount.toFixed(2)}</span>
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '0.22rem', gap: '8px' }}>
                        <span style={{ color: '#475569' }}>Tax / GST (5%):</span>
                        <span style={{ fontFamily: 'monospace', color: applyGst ? '#0f172a' : '#94a3b8', whiteSpace: 'nowrap' }}>
                          {applyGst ? `₹${gstAmount.toFixed(2)}` : '₹0.00 (Exempt)'}
                        </span>
                      </div>

                      <div
                        style={{
                          borderTop: '1px solid #cbd5e1',
                          paddingTop: '0.3rem',
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontWeight: 800,
                          fontSize: isA5Any ? '0.86rem' : '0.96rem',
                          color: '#b91c1c',
                          gap: '8px',
                        }}
                      >
                        <span style={{ whiteSpace: 'nowrap' }}>Current Bill Total:</span>
                        <span style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>₹{summary.billTotal.toFixed(2)}</span>
                      </div>
                    </div>

                    <div style={{ borderTop: '1px dashed #cbd5e1', marginTop: '0.3rem', paddingTop: '0.28rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                      {summary.prevDue !== 0 && (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: isA5Any ? '0.74rem' : '0.8rem', color: '#475569', gap: '8px' }}>
                            <span style={{ whiteSpace: 'nowrap' }}>{summary.prevDue < 0 ? 'Previous Advance:' : 'Previous Due:'}</span>
                            <span style={{ fontFamily: 'monospace', color: summary.prevDue < 0 ? '#15803d' : '#b91c1c', fontWeight: 700, whiteSpace: 'nowrap' }}>
                              {summary.prevDue < 0 ? `-₹${Math.abs(summary.prevDue).toFixed(2)}` : `₹${summary.prevDue.toFixed(2)}`}
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: isA5Any ? '0.75rem' : '0.81rem', color: '#0f172a', fontWeight: 700, gap: '8px' }}>
                            <span style={{ whiteSpace: 'nowrap' }}>{summary.prevDue < 0 ? 'Net After Advance:' : 'Bill + Pre Due:'}</span>
                            <span style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>₹{summary.billPlusPreDue.toFixed(2)}</span>
                          </div>
                        </>
                      )}
                      {summary.cashPaid > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: isA5Any ? '0.74rem' : '0.8rem', color: '#0f172a', gap: '8px' }}>
                          <span style={{ whiteSpace: 'nowrap' }}>Cash Paid:</span>
                          <span style={{ fontFamily: 'monospace', color: '#b91c1c', fontWeight: 700, whiteSpace: 'nowrap' }}>-₹{summary.cashPaid.toFixed(2)}</span>
                        </div>
                      )}
                      {summary.gpayPaid > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: isA5Any ? '0.74rem' : '0.8rem', color: '#0f172a', gap: '8px' }}>
                          <span style={{ whiteSpace: 'nowrap' }}>GPay / UPI Paid:</span>
                          <span style={{ fontFamily: 'monospace', color: '#b91c1c', fontWeight: 700, whiteSpace: 'nowrap' }}>-₹{summary.gpayPaid.toFixed(2)}</span>
                        </div>
                      )}
                      {summary.totalPaid > 0 && summary.cashPaid === 0 && summary.gpayPaid === 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: isA5Any ? '0.74rem' : '0.8rem', color: '#0f172a', gap: '8px' }}>
                          <span style={{ whiteSpace: 'nowrap' }}>Paid Amount:</span>
                          <span style={{ fontFamily: 'monospace', color: '#b91c1c', fontWeight: 700, whiteSpace: 'nowrap' }}>-₹{summary.totalPaid.toFixed(2)}</span>
                        </div>
                      )}
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontWeight: 900,
                          fontSize: isA5Any ? '0.88rem' : '0.98rem',
                          color: '#0f172a',
                          background: '#fef2f2',
                          padding: isA5Any ? '0.26rem 0.42rem' : '0.34rem 0.5rem',
                          borderRadius: '4px',
                          marginTop: '2px',
                          border: '1px solid #fecaca',
                          gap: '8px',
                        }}
                      >
                        <span style={{ whiteSpace: 'nowrap' }}>Net Account Due:</span>
                        <span style={{ fontFamily: 'monospace', color: '#b91c1c', whiteSpace: 'nowrap' }}>
                          ₹{totalAccountDue.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Footer Notes */}
                {storeFooterNotes && (
                  <div
                    style={{
                      marginTop: isA5Any ? '0.4rem' : '0.6rem',
                      padding: isA5Any ? '0.3rem 0.5rem' : '0.45rem 0.7rem',
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '4px',
                      fontSize: isA5Any ? '0.66rem' : '0.74rem',
                      color: '#475569',
                      fontStyle: 'italic',
                    }}
                  >
                    {storeFooterNotes}
                  </div>
                )}

                {/* Authorized Signatures */}
                <div
                  style={{
                    marginTop: isA5Any ? '0.45rem' : '0.7rem',
                    paddingTop: isA5Any ? '0.35rem' : '0.55rem',
                    borderTop: '1px solid #cbd5e1',
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '1rem',
                    textAlign: 'center',
                    fontSize: isA5Any ? '0.68rem' : '0.74rem',
                    color: '#475569',
                  }}
                >
                  <div>
                    <div style={{ height: isA5Any ? '18px' : '26px' }} />
                    <div style={{ borderTop: '1px dashed #94a3b8', paddingTop: '3px', fontWeight: 600 }}>
                      Customer Signature &amp; Seal
                    </div>
                  </div>
                  <div>
                    <div style={{ height: isA5Any ? '18px' : '26px' }} />
                    <div style={{ borderTop: '1px dashed #94a3b8', paddingTop: '3px', fontWeight: 700, color: '#b91c1c' }}>
                      For {storeName} (Authorized Signatory)
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
