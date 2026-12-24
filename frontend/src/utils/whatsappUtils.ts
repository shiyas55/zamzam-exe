/**
 * Zamzam Foods - Professional WhatsApp Business Sharing Utilities
 * Formats 100% dynamic, customer-facing operational messages without hardcoded company info.
 * Dynamically pulls business name, phone, GSTIN, store address, and UPI ID from system settings.
 */
import { BRAND_CONFIG } from '../config/brandConfig';
import { DEFAULT_UPI_ID } from './qrCode';

export interface DynamicStoreInfo {
  businessName: string;
  businessPhone: string;
  gstNumber: string;
  address: string;
  upiId: string;
  email: string;
}

/**
 * Returns dynamic business identity from cached settings with fallback to BRAND_CONFIG
 */
export function getDynamicStoreInfo(override?: Partial<DynamicStoreInfo>): DynamicStoreInfo {
  let cached: Record<string, any> | null = null;
  try {
    const raw = localStorage.getItem('zamzam_system_settings');
    if (raw) cached = JSON.parse(raw);
  } catch {}

  const businessName =
    override?.businessName?.trim() ||
    cached?.business_name?.trim() ||
    BRAND_CONFIG.fullName ||
    'Zamzam Foods Wholesale';

  const businessPhone =
    override?.businessPhone?.trim() ||
    cached?.phone_number?.trim() ||
    BRAND_CONFIG.phone ||
    '+91 98470 12345';

  const gstNumber =
    override?.gstNumber?.trim() ||
    cached?.gst_number?.trim() ||
    '';

  const address =
    override?.address?.trim() ||
    cached?.address?.trim() ||
    'Main Road, Pandikkad, Malappuram, Kerala';

  const upiId =
    override?.upiId?.trim() ||
    cached?.upi_id?.trim() ||
    DEFAULT_UPI_ID;

  const qrUrlRaw = (cached?.invoice_qr_url || '').trim();

  const email =
    override?.email?.trim() ||
    cached?.email?.trim() ||
    'info@zamzamfoods.com';

  return {
    businessName,
    businessPhone,
    gstNumber,
    address,
    upiId,
    email,
  };
}

function getPaymentQrUrlLine(): string {
  try {
    const raw = localStorage.getItem('zamzam_system_settings');
    if (raw) {
      const qr = (JSON.parse(raw)?.invoice_qr_url || '').trim();
      if (/^https?:\/\//i.test(qr)) {
        return `Payment Link: ${qr}\n`;
      }
    }
  } catch {}
  return '';
}

// Backward-compatible exports
export const BUSINESS_NAME = BRAND_CONFIG.fullName;
export const BUSINESS_PHONE = BRAND_CONFIG.phone;

export function cleanPhoneNumber(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.length === 10) {
    return `91${digits}`; // Default to India country code if 10 digits
  }
  return digits;
}

export function isWhatsAppActive(): boolean {
  try {
    const raw = localStorage.getItem('zamzam_system_settings');
    if (raw) {
      const data = JSON.parse(raw);
      if (data.is_whatsapp_enabled === false) return false;
    }
  } catch {}
  return true;
}

export function openWhatsApp(phone: string | undefined, message: string) {
  if (!isWhatsAppActive()) {
    console.warn('WhatsApp messaging is disabled by system administrator.');
    return;
  }
  const cleanPhone = cleanPhoneNumber(phone);
  const encodedText = encodeURIComponent(message);
  const url = cleanPhone ? `https://wa.me/${cleanPhone}?text=${encodedText}` : `https://wa.me/?text=${encodedText}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export interface InvoiceShareData {
  customerName: string;
  orderNumber: string;
  date: string;
  items: Array<{ name: string; quantity: number; unitPrice: string | number; subtotal: string | number }>;
  totalAmount: string | number;
  discountAmount?: string | number;
  gstAmount?: string | number;
  paidCash?: string | number;
  paidGpay?: string | number;
  paidAmount?: string | number;
  outstandingBalance?: string | number;
  businessOverride?: Partial<DynamicStoreInfo>;
}

export interface BillSummaryCalc {
  billTotal: number;
  discount: number;
  gst: number;
  prevDue: number;
  billPlusPreDue: number;
  cashPaid: number;
  gpayPaid: number;
  totalPaid: number;
  netAccountDue: number;
}

export function computeBillSummary(input: {
  billTotal?: number | string;
  discount?: number | string;
  gst?: number | string;
  prevDue?: number | string;
  cashPaid?: number | string;
  gpayPaid?: number | string;
  paidAmount?: number | string;
}): BillSummaryCalc {
  const round2 = (n: number) => Math.round((Math.max(0, n) + Number.EPSILON) * 100) / 100;
  const roundSigned2 = (n: number) => {
    const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
    return Object.is(rounded, -0) ? 0 : rounded;
  };
  const billTotal = round2(Number(input.billTotal || 0));
  const discount = round2(Number(input.discount || 0));
  const gst = round2(Number(input.gst || 0));
  const prevDue = roundSigned2(Number(input.prevDue || 0));
  const cashPaid = round2(Number(input.cashPaid || 0));
  const gpayPaid = round2(Number(input.gpayPaid || 0));
  const totalPaid = round2(Math.max(cashPaid + gpayPaid, Number(input.paidAmount || 0)));
  const billPlusPreDue = roundSigned2(prevDue + billTotal);
  const netAccountDue = roundSigned2(billPlusPreDue - totalPaid);
  return {
    billTotal,
    discount,
    gst,
    prevDue,
    billPlusPreDue,
    cashPaid,
    gpayPaid,
    totalPaid,
    netAccountDue,
  };
}

export function generateInvoiceCaption(data: Omit<InvoiceShareData, 'items'>): string {
  const store = getDynamicStoreInfo(data.businessOverride);
  const s = computeBillSummary({
    billTotal: data.totalAmount,
    discount: data.discountAmount,
    gst: data.gstAmount,
    prevDue: data.outstandingBalance,
    cashPaid: data.paidCash,
    gpayPaid: data.paidGpay,
    paidAmount: data.paidAmount,
  });

  const lines = [
    `*${store.businessName.toUpperCase()}*`,
    `TAX INVOICE: *#${data.orderNumber}*`,
    `Date: ${data.date}`,
    `Customer: *${data.customerName}*`,
  ];
  if (s.discount > 0) lines.push(`Discount: -₹${s.discount.toFixed(2)}`);
  lines.push(`Current Bill: ₹${s.billTotal.toFixed(2)}`);
  if (s.prevDue > 0) {
    lines.push(`Previous Due: ₹${s.prevDue.toFixed(2)}`);
    lines.push(`Bill + Pre Due: ₹${s.billPlusPreDue.toFixed(2)}`);
  } else if (s.prevDue < 0) {
    lines.push(`Previous Advance: -₹${Math.abs(s.prevDue).toFixed(2)}`);
    lines.push(`Net After Advance: ₹${s.billPlusPreDue.toFixed(2)}`);
  }
  if (s.cashPaid > 0) lines.push(`Cash Paid: -₹${s.cashPaid.toFixed(2)}`);
  if (s.gpayPaid > 0) lines.push(`GPay / UPI Paid: -₹${s.gpayPaid.toFixed(2)}`);
  if (s.totalPaid > 0 && s.cashPaid === 0 && s.gpayPaid === 0) {
    lines.push(`Paid Amount: -₹${s.totalPaid.toFixed(2)}`);
  }
  lines.push(`*Net Account Due: ₹${s.netAccountDue.toFixed(2)}*`);
  lines.push('', `Thank you for choosing ${store.businessName}!`);
  return lines.join('\n');
}

export function generateInvoiceMessage(data: InvoiceShareData): string {
  const store = getDynamicStoreInfo(data.businessOverride);

  const itemLines = data.items
    .map(
      (it) =>
        `• ${it.name} x ${it.quantity} @ ₹${Number(it.unitPrice).toFixed(2)} = ₹${Number(it.subtotal).toFixed(2)}`
    )
    .join('\n');

  const s = computeBillSummary({
    billTotal: data.totalAmount,
    discount: data.discountAmount,
    gst: data.gstAmount,
    prevDue: data.outstandingBalance,
    cashPaid: data.paidCash,
    gpayPaid: data.paidGpay,
    paidAmount: data.paidAmount,
  });

  let text = `*${store.businessName.toUpperCase()}*\n`;
  if (store.gstNumber) {
    text += `GSTIN: *${store.gstNumber}*\n`;
  }
  text += `Ph: ${store.businessPhone}\n`;
  text += `--------------------------------\n`;
  text += `TAX INVOICE: *#${data.orderNumber}*\n`;
  text += `Date: ${data.date}\n`;
  text += `Customer: *${data.customerName}*\n`;
  text += `--------------------------------\n`;
  if (itemLines) {
    text += `*ITEMS:*\n${itemLines}\n\n`;
  }
  if (s.discount > 0) {
    text += `*Discount / Expense:* -₹${s.discount.toFixed(2)}\n`;
  }
  if (s.gst > 0) {
    text += `*Subtotal:* ₹${(s.billTotal - s.gst).toFixed(2)}\n`;
    text += `*GST (5%):* ₹${s.gst.toFixed(2)}\n`;
  }
  text += `*Current Bill Total:* ₹${s.billTotal.toFixed(2)}\n`;
  if (s.prevDue > 0) {
    text += `*Previous Due:* ₹${s.prevDue.toFixed(2)}\n`;
    text += `*Bill + Pre Due:* ₹${s.billPlusPreDue.toFixed(2)}\n`;
  }
  if (s.cashPaid > 0) {
    text += `*Cash Paid:* -₹${s.cashPaid.toFixed(2)}\n`;
  }
  if (s.gpayPaid > 0) {
    text += `*GPay / UPI Paid:* -₹${s.gpayPaid.toFixed(2)}\n`;
  }
  if (s.totalPaid > 0 && s.cashPaid === 0 && s.gpayPaid === 0) {
    text += `*Paid Amount:* -₹${s.totalPaid.toFixed(2)}\n`;
  }
  text += `*Net Account Due:* ₹${s.netAccountDue.toFixed(2)}\n`;
  if (store.upiId) {
    text += `\n*UPI Payment:* \`${store.upiId}\`\n`;
  }
  text += `--------------------------------\n`;
  text += `Thank you for your business!\n*${store.businessName}*\n${store.address}`;

  return text;
}

export interface PaymentShareData {
  customerName: string;
  paymentNumber: string;
  amount: string | number;
  paymentMethod: string;
  date: string;
  remainingBalance?: string | number;
  businessOverride?: Partial<DynamicStoreInfo>;
}

export function generatePaymentReceiptMessage(data: PaymentShareData): string {
  const store = getDynamicStoreInfo(data.businessOverride);
  const methodLabel = data.paymentMethod === 'GPAY_UPI' ? 'GPay / UPI' : 'Cash';
  const remaining = Number(data.remainingBalance || 0);

  let text = `*${store.businessName.toUpperCase()}*\n`;
  if (store.gstNumber) {
    text += `GSTIN: *${store.gstNumber}*\n`;
  }
  text += `Ph: ${store.businessPhone}\n`;
  text += `--------------------------------\n`;
  text += `*OFFICIAL PAYMENT RECEIPT*\n`;
  text += `Receipt No: *#${data.paymentNumber}*\n`;
  text += `Date: ${data.date}\n`;
  text += `Received From: *${data.customerName}*\n`;
  text += `--------------------------------\n`;
  text += `*Amount Received:* ₹${Number(data.amount).toFixed(2)}\n`;
  text += `*Payment Mode:* ${methodLabel}\n`;
  if (remaining > 0) {
    text += `*Remaining Outstanding Balance:* ₹${remaining.toFixed(2)}\n`;
  } else {
    text += `*Account Balance Status:* All Clear (₹0.00) ✓\n`;
  }
  text += `--------------------------------\n`;
  text += `Thank you for your prompt payment!\n*${store.businessName}*`;

  return text;
}

export interface BalanceShareData {
  customerName: string;
  outstandingBalance: string | number;
  creditLimit?: string | number;
  date: string;
  businessOverride?: Partial<DynamicStoreInfo>;
}

export function generateBalanceReminderMessage(data: BalanceShareData): string {
  const store = getDynamicStoreInfo(data.businessOverride);
  const balance = Number(data.outstandingBalance || 0);

  let text = `*${store.businessName.toUpperCase()}*\n`;
  if (store.gstNumber) {
    text += `GSTIN: *${store.gstNumber}*\n`;
  }
  text += `Ph: ${store.businessPhone}\n`;
  text += `--------------------------------\n`;
  text += `*ACCOUNT STATEMENT & DUE NOTICE*\n`;
  text += `Date: ${data.date}\n`;
  text += `Customer Shop: *${data.customerName}*\n`;
  text += `--------------------------------\n`;
  text += `*Current Outstanding Balance:* ₹${balance.toFixed(2)}\n`;
  if (data.creditLimit && Number(data.creditLimit) > 0) {
    text += `Credit Limit: ₹${Number(data.creditLimit).toFixed(2)}\n`;
  }
  if (store.upiId) {
    text += `\n*Pay via UPI / GPay:* \`${store.upiId}\`\n`;
  }
  text += getPaymentQrUrlLine();
  text += `--------------------------------\n`;
  text += `Please arrange for settlement at your earliest convenience.\n`;
  text += `For billing inquiries, contact ${store.businessPhone}.\n*${store.businessName}*`;

  return text;
}

export interface CustomerStatementShareData {
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  route?: string;
  statementDate: string;
  totalOrdersCount: number;
  totalOrdersAmount: number | string;
  totalPaymentsAmount: number | string;
  outstandingBalance: number | string;
  recentTransactions?: Array<{
    date: string;
    type: 'ORDER' | 'PAYMENT';
    ref: string;
    amount: number | string;
  }>;
  businessOverride?: Partial<DynamicStoreInfo>;
}

export function generateCustomerStatementMessage(data: CustomerStatementShareData): string {
  const store = getDynamicStoreInfo(data.businessOverride);
  const balance = Number(data.outstandingBalance || 0);

  let text = `*${store.businessName.toUpperCase()}*\n`;
  if (store.gstNumber) {
    text += `GSTIN: *${store.gstNumber}*\n`;
  }
  text += `Ph: ${store.businessPhone}\n`;
  text += `Address: ${store.address}\n`;
  text += `--------------------------------\n`;
  text += `*CUSTOMER ACCOUNT STATEMENT*\n`;
  text += `Shop Name: *${data.customerName}*\n`;
  if (data.route) text += `Route: ${data.route}\n`;
  if (data.customerPhone) text += `Phone: ${data.customerPhone}\n`;
  text += `Statement Date: ${data.statementDate}\n`;
  text += `--------------------------------\n`;
  text += `*Total Orders Placed:* ${data.totalOrdersCount} (₹${Number(data.totalOrdersAmount).toFixed(2)})\n`;
  text += `*Total Paid to Date:* ₹${Number(data.totalPaymentsAmount).toFixed(2)}\n`;
  text += `*Current Outstanding Due:* *₹${balance.toFixed(2)}*\n`;

  if (data.recentTransactions && data.recentTransactions.length > 0) {
    text += `\n*Recent Activity:*\n`;
    data.recentTransactions.slice(0, 5).forEach((tx) => {
      const typeLabel = tx.type === 'ORDER' ? 'Order' : 'Payment Received';
      const sign = tx.type === 'ORDER' ? '+' : '-';
      text += `• ${tx.date} | ${typeLabel} #${tx.ref}: ${sign}₹${Number(tx.amount).toFixed(2)}\n`;
    });
  }

  if (store.upiId) {
    text += `\n*Pay via UPI / GPay:* \`${store.upiId}\`\n`;
  }
  text += getPaymentQrUrlLine();
  text += `--------------------------------\n`;
  text += `Thank you for your business!\n*${store.businessName}*\nInquiries: ${store.businessPhone}`;

  return text;
}

export interface DeliverySummaryShareData {
  customerName: string;
  orderNumber: string;
  driverName?: string;
  status: string;
  totalAmount: string | number;
  date: string;
  businessOverride?: Partial<DynamicStoreInfo>;
}

export function generateDeliverySummaryMessage(data: DeliverySummaryShareData): string {
  const store = getDynamicStoreInfo(data.businessOverride);

  let text = `*${store.businessName.toUpperCase()}*\n`;
  if (store.gstNumber) {
    text += `GSTIN: *${store.gstNumber}*\n`;
  }
  text += `--------------------------------\n`;
  text += `*DELIVERY DISPATCH UPDATE*\n`;
  text += `Customer: *${data.customerName}*\n`;
  text += `Order No: *#${data.orderNumber}*\n`;
  text += `Status: *${data.status}*\n`;
  text += `Date: ${data.date}\n`;
  if (data.driverName) {
    text += `Delivery Person: ${data.driverName}\n`;
  }
  text += `Total Bill Amount: ₹${Number(data.totalAmount).toFixed(2)}\n`;
  text += `--------------------------------\n`;
  text += `Thank you for choosing *${store.businessName}*!\nPh: ${store.businessPhone}`;

  return text;
}
