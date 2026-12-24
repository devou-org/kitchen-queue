/**
 * Standard ESC/POS commands
 */
const ESC = 0x1b;
const GS = 0x1d;

export const ESCPOS = {
  INIT: Buffer.from([ESC, 0x40]),
  ALIGN_LEFT: Buffer.from([ESC, 0x61, 0x00]),
  ALIGN_CENTER: Buffer.from([ESC, 0x61, 0x01]),
  ALIGN_RIGHT: Buffer.from([ESC, 0x61, 0x02]),
  BOLD_ON: Buffer.from([ESC, 0x45, 0x01]),
  BOLD_OFF: Buffer.from([ESC, 0x45, 0x00]),
  TEXT_NORMAL: Buffer.from([GS, 0x21, 0x00]),
  TEXT_DOUBLE_HEIGHT: Buffer.from([GS, 0x21, 0x01]),
  TEXT_DOUBLE_WIDTH: Buffer.from([GS, 0x21, 0x10]),
  TEXT_DOUBLE_SIZE: Buffer.from([GS, 0x21, 0x11]),
  FONT_A: Buffer.from([ESC, 0x4d, 0x00]),
  FONT_B: Buffer.from([ESC, 0x4d, 0x01]),
  FEED_LINES: (n: number) => Buffer.from([ESC, 0x64, Math.max(1, Math.min(n, 10))]),
  PAPER_CUT_FULL: Buffer.from([GS, 0x56, 0x00]),
  PAPER_CUT_PARTIAL: Buffer.from([GS, 0x56, 0x01]),
};

const LINE_WIDTH = 42; // Standard 80mm thermal receipt line length

function padTwoCols(left: string, right: string, width = LINE_WIDTH): string {
  const leftStr = left || '';
  const rightStr = right || '';
  const spaceNeeded = width - leftStr.length - rightStr.length;
  if (spaceNeeded >= 1) {
    return leftStr + ' '.repeat(spaceNeeded) + rightStr;
  }
  // If left string is too long, wrap it
  const maxLeft = Math.max(1, width - rightStr.length - 1);
  const truncatedLeft = leftStr.slice(0, maxLeft);
  return truncatedLeft + ' ' + rightStr;
}

export interface KotPrintItem {
  name?: string;
  product_name?: string;
  quantity: number;
  counter?: string;
  notes?: string;
  item_note?: string;
  selected_variant?: { id: string; name: string; price?: number };
  selected_customizations?: Array<{ id: string; name: string; price?: number }>;
  customization_summary?: string;
}

export interface KotPrintData {
  restaurantName?: string;
  timezone?: string;
  ticketNumber: number | string;
  orderType?: string;
  tableNumber?: string;
  customerName?: string;
  phone?: string;
  staffName?: string;
  createdAt?: string | Date;
  counterName?: string;
  items: KotPrintItem[];
  notes?: string;
  isAddOn?: boolean;
}

/**
 * Format and build raw ESC/POS byte buffer for a Kitchen Order Ticket (KOT)
 */
export function buildKotEscposBuffer(data: KotPrintData): Buffer {
  const parts: Buffer[] = [];

  const addRaw = (b: Buffer) => parts.push(b);
  const addText = (text: string) => parts.push(Buffer.from(text, 'utf-8'));
  const addLine = (text: string) => addText(text + '\n');

  // 1. Initialize printer & set Font A (12x24)
  addRaw(ESCPOS.INIT);
  addRaw(ESCPOS.FONT_A);

  // 2. Header
  addRaw(ESCPOS.ALIGN_CENTER);
  addRaw(ESCPOS.BOLD_ON);
  addRaw(ESCPOS.TEXT_DOUBLE_SIZE);
  addLine(data.restaurantName || 'QDINE');

  addRaw(ESCPOS.TEXT_NORMAL);
  addRaw(ESCPOS.BOLD_ON);
  if (data.isAddOn) {
    addLine('*** RUNNING KOT (ADD-ON) ***');
  } else {
    addLine('*** KITCHEN ORDER TICKET ***');
  }
  addRaw(ESCPOS.BOLD_OFF);

  // 3. Counter Banner (Prominent)
  const counterTitle = (data.counterName || 'ALL COUNTERS').toUpperCase();
  addLine('==========================================');
  addRaw(ESCPOS.BOLD_ON);
  addRaw(ESCPOS.TEXT_DOUBLE_HEIGHT);
  addLine(`[ COUNTER: ${counterTitle} ]`);
  addRaw(ESCPOS.TEXT_NORMAL);
  addRaw(ESCPOS.BOLD_OFF);
  addLine('==========================================');

  // 4. Ticket and Order Metadata
  addRaw(ESCPOS.ALIGN_LEFT);
  const ticketPadded = `#${String(data.ticketNumber).padStart(3, '0')}`;
  const orderType = (data.orderType || 'DINE_IN').replace('_', '-').toUpperCase();

  addRaw(ESCPOS.BOLD_ON);
  addLine(padTwoCols(`TICKET: ${ticketPadded}`, `TYPE: ${orderType}`));
  addRaw(ESCPOS.BOLD_OFF);

  if (data.tableNumber) {
    const rawTable = String(data.tableNumber).trim();
    const tableDisplay = rawTable.toLowerCase().startsWith('table') ? rawTable : `Table ${rawTable}`;
    addRaw(ESCPOS.BOLD_ON);
    addLine(`TABLE: ${tableDisplay}`);
    addRaw(ESCPOS.BOLD_OFF);
  }

  // Format date & time according to restaurant timezone
  const parsedDate = data.createdAt ? new Date(data.createdAt) : new Date();
  const now = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const tz = data.timezone || 'Asia/Kolkata';
  let dateStr: string;
  let timeStr: string;
  try {
    dateStr = now.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: tz,
    });
    timeStr = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: tz,
    });
  } catch {
    dateStr = now.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    timeStr = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    });
  }
  addLine(padTwoCols(`DATE: ${dateStr}`, timeStr));

  if (data.customerName && data.customerName !== 'Guest') {
    addLine(`CUSTOMER: ${data.customerName}`);
  }
  if (data.staffName) {
    addLine(`SERVER: ${data.staffName}`);
  }

  // 5. Items Section
  addLine('------------------------------------------');
  addRaw(ESCPOS.BOLD_ON);
  addLine(padTwoCols('ITEM', 'QTY'));
  addRaw(ESCPOS.BOLD_OFF);
  addLine('------------------------------------------');

  let totalQty = 0;
  for (const item of data.items) {
    let itemName = (item.product_name || item.name || 'Item').trim();
    if (item.selected_variant?.name) {
      itemName += ` (${item.selected_variant.name})`;
    }
    const qty = Number(item.quantity) || 1;
    totalQty += qty;

    addRaw(ESCPOS.BOLD_ON);
    addLine(padTwoCols(itemName, `x ${qty}`));
    addRaw(ESCPOS.BOLD_OFF);

    if (item.customization_summary) {
      addLine(`  + ${item.customization_summary}`);
    }

    const note = item.notes || item.item_note;
    if (note) {
      addLine(`  * Note: ${note}`);
    }
  }

  addLine('------------------------------------------');
  addRaw(ESCPOS.BOLD_ON);
  addLine(padTwoCols('TOTAL ITEMS:', String(totalQty)));
  addRaw(ESCPOS.BOLD_OFF);

  // 6. Special Instructions (Order level notes)
  if (data.notes && data.notes.trim()) {
    addLine('------------------------------------------');
    addRaw(ESCPOS.BOLD_ON);
    addLine('SPECIAL INSTRUCTIONS:');
    addRaw(ESCPOS.BOLD_OFF);
    addLine(`"${data.notes.trim()}"`);
  }

  addLine('==========================================');

  // 7. Feed lines and cut paper
  addRaw(ESCPOS.FEED_LINES(4));
  addRaw(ESCPOS.PAPER_CUT_FULL);

  return Buffer.concat(parts);
}

function formatAmt(n: number | string | undefined | null): string {
  const num = Number(n) || 0;
  return `Rs.${num.toFixed(2)}`;
}

export interface BillPrintItem {
  name?: string;
  product_name?: string;
  quantity: number;
  price?: number;
  price_at_purchase?: number;
  notes?: string;
  item_note?: string;
  selected_variant?: { id: string; name: string; price?: number };
  selected_customizations?: Array<{ id: string; name: string; price?: number }>;
  customization_summary?: string;
}

export interface BillPrintData {
  restaurantName?: string;
  logoUrl?: string;
  logoEscposBase64?: string;
  billHeaderDisplay?: 'BOTH' | 'NAME' | 'LOGO';
  footerMessage?: string;
  timezone?: string;
  address?: string;
  phone?: string;
  gstNumber?: string;
  ticketNumber: number | string;
  orderType?: string;
  tableNumber?: string;
  customerName?: string;
  customerPhone?: string;
  staffName?: string;
  createdAt?: string | Date;
  items: BillPrintItem[];
  subtotal?: number;
  gstType?: string;
  gstRate?: number;
  gstAmount?: number;
  discountAmount?: number;
  totalPrice: number;
  paymentMethod?: string;
  isPaid?: boolean;
  notes?: string;
}

/**
 * Build a standard ESC/POS raster bit-image command (GS v 0)
 * @param widthPx Image width in pixels (rounded/padded to multiple of 8)
 * @param heightPx Image height in pixels
 * @param bitmapBytes Packed 1-bit MSB-first monochrome bitmap bytes ((widthPx / 8) * heightPx)
 */
export function buildEscposRasterCommand(
  widthPx: number,
  heightPx: number,
  bitmapBytes: Uint8Array
): Buffer {
  const widthBytes = Math.ceil(widthPx / 8);
  const xL = widthBytes & 0xff;
  const xH = (widthBytes >> 8) & 0xff;
  const yL = heightPx & 0xff;
  const yH = (heightPx >> 8) & 0xff;
  const header = Buffer.from([GS, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
  return Buffer.concat([header, Buffer.from(bitmapBytes)]);
}

/**
 * Format and build raw ESC/POS byte buffer for a Customer Bill / Invoice
 * Formatted to match the clean, modern BillTemplate on 80mm thermal printers.
 */
export function buildBillEscposBuffer(data: BillPrintData): Buffer {
  const parts: Buffer[] = [];

  const addRaw = (b: Buffer) => parts.push(b);
  const addText = (text: string) => parts.push(Buffer.from(text, 'utf-8'));
  const addLine = (text: string) => addText(text + '\n');

  // 1. Initialize printer & set Font A (12x24)
  addRaw(ESCPOS.INIT);
  addRaw(ESCPOS.FONT_A);

  // 2. Restaurant Logo (ESC/POS GS v 0 raster) + Header (Centered)
  const headerDisplay = data.billHeaderDisplay || 'BOTH';
  const showLogo = headerDisplay === 'BOTH' || headerDisplay === 'LOGO';
  const showName = headerDisplay === 'BOTH' || headerDisplay === 'NAME';

  addRaw(ESCPOS.ALIGN_CENTER);
  if (showLogo && data.logoEscposBase64) {
    try {
      const logoBuf = Buffer.from(data.logoEscposBase64, 'base64');
      if (logoBuf.length > 0) {
        addRaw(logoBuf);
        addLine('');
        addRaw(ESCPOS.ALIGN_CENTER);
      }
    } catch {
      // Ignore invalid logo buffer
    }
  }
  if (showName) {
    addRaw(ESCPOS.BOLD_ON);
    addRaw(ESCPOS.TEXT_DOUBLE_SIZE);
    addLine(data.restaurantName || 'QDINE');
    addRaw(ESCPOS.TEXT_NORMAL);
    addRaw(ESCPOS.BOLD_OFF);
  }

  if (data.address) {
    const addrParts = data.address.split(/[\r\n]+/);
    for (const part of addrParts) {
      const trimmed = part.trim();
      if (trimmed) addLine(trimmed);
    }
  }

  if (data.phone) {
    addLine(`Tel: ${data.phone.trim()}`);
  }

  if (data.gstNumber) {
    addLine(`GSTIN: ${data.gstNumber.trim()}`);
  }

  addLine('------------------------------------------');

  // 3. 2x2 Order Metadata Grid (Centered below address)
  addRaw(ESCPOS.ALIGN_CENTER);
  if (data.ticketNumber !== undefined && data.ticketNumber !== null && String(data.ticketNumber).trim() !== '') {
    const ticketPadded = `#${String(data.ticketNumber).padStart(3, '0')}`;
    addRaw(ESCPOS.BOLD_ON);
    addLine(padTwoCols('ORDER NO.', ticketPadded));
    addRaw(ESCPOS.BOLD_OFF);
    addLine('');
  }
  const orderType = (data.orderType || (data.tableNumber ? 'Dine-in' : 'Takeaway')).replace('_', '-');
  const orderTypeDisplay = orderType.charAt(0).toUpperCase() + orderType.slice(1);

  const parsedDate = data.createdAt ? new Date(data.createdAt) : new Date();
  const now = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const tz = data.timezone || 'Asia/Kolkata';
  let dateStr: string;
  let timeStr: string;
  try {
    dateStr = now.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: tz,
    });
    timeStr = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: tz,
    });
  } catch {
    dateStr = now.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
    timeStr = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    });
  }
  const dateTimeStr = `${dateStr}, ${timeStr}`;

  addRaw(ESCPOS.BOLD_ON);
  addLine(padTwoCols('DATE & TIME', 'ORDER TYPE'));
  addRaw(ESCPOS.BOLD_OFF);
  addLine(padTwoCols(dateTimeStr, orderTypeDisplay));
  addLine('');

  const custDisplay = data.customerName || 'Guest';
  const tableDisplay = data.tableNumber
    ? (String(data.tableNumber).toLowerCase().startsWith('table') ? String(data.tableNumber) : String(data.tableNumber))
    : (data.ticketNumber ? `#${String(data.ticketNumber).padStart(3, '0')}` : '-');

  addRaw(ESCPOS.BOLD_ON);
  addLine(padTwoCols('CUSTOMER', 'TABLE'));
  addRaw(ESCPOS.BOLD_OFF);
  addLine(padTwoCols(custDisplay, tableDisplay));

  if (data.staffName) {
    addLine(padTwoCols('SERVER', data.staffName));
  }

  // 4. Itemized Table (Matching ITEM | QTY | PRICE | TOTAL)
  addLine('------------------------------------------');
  addRaw(ESCPOS.BOLD_ON);
  addLine('ITEM                    QTY   PRICE   TOTAL');
  addRaw(ESCPOS.BOLD_OFF);
  addLine('------------------------------------------');

  let calcSubtotal = 0;
  for (const item of data.items) {
    const qty = Number(item.quantity) || 1;
    const price = Number(item.price_at_purchase ?? item.price ?? 0);
    const isFree = price === 0;
    let name = (item.product_name || item.name || 'Item').trim().toUpperCase() + (isFree ? ' [FREE]' : '');
    if (item.selected_variant?.name) {
      name += ` (${item.selected_variant.name.toUpperCase()})`;
    }
    const itemTotal = qty * price;
    calcSubtotal += itemTotal;

    const maxNameLen = 22;
    const qtyStr = String(qty).padStart(4, ' ');
    const priceStr = price.toFixed(2).padStart(7, ' ');
    const totalStr = itemTotal.toFixed(2).padStart(8, ' ');

    addRaw(ESCPOS.BOLD_ON);
    if (name.length <= maxNameLen) {
      addLine(name.padEnd(23, ' ') + qtyStr + priceStr + totalStr);
    } else {
      addLine(name.slice(0, maxNameLen).padEnd(23, ' ') + qtyStr + priceStr + totalStr);
      addLine('  ' + name.slice(maxNameLen).trim());
    }
    addRaw(ESCPOS.BOLD_OFF);

    if (item.customization_summary) {
      addLine(`  + ${item.customization_summary}`);
    }

    const note = item.notes || item.item_note;
    if (note) {
      addLine(`  * Note: ${note.trim()}`);
    }

    // Blank line gap after each item (universally supported across all ESC/POS printers)
    addLine('');
  }

  // 5. Totals & Tax Breakdown
  addLine('------------------------------------------');
  const subtotal = data.subtotal !== undefined ? Number(data.subtotal) : calcSubtotal;
  addLine(padTwoCols('Subtotal', `Rs.${subtotal.toFixed(2)}`));

  if (data.gstType === 'REGULAR' && (data.gstRate || data.gstAmount)) {
    const rate = Number(data.gstRate) || 0;
    const amount = Number(data.gstAmount) || 0;
    const halfRate = rate / 2;
    const halfAmount = Math.round((amount / 2) * 100) / 100;
    addLine(padTwoCols(`CGST ${halfRate}%`, `Rs.${halfAmount.toFixed(2)}`));
    addLine(padTwoCols(`SGST ${halfRate}%`, `Rs.${halfAmount.toFixed(2)}`));
    addLine(padTwoCols(`Total GST ${rate}%`, `Rs.${amount.toFixed(2)}`));
  }

  if (data.discountAmount && Number(data.discountAmount) > 0) {
    addLine(padTwoCols('Discount', `-Rs.${Number(data.discountAmount).toFixed(2)}`));
  }

  // 6. Grand Total (Double Height + Bold)
  addLine('==========================================');
  addRaw(ESCPOS.BOLD_ON);
  addRaw(ESCPOS.TEXT_DOUBLE_HEIGHT);
  addLine(padTwoCols('Grand Total', `Rs.${Number(data.totalPrice).toFixed(2)}`));
  addRaw(ESCPOS.TEXT_NORMAL);
  addRaw(ESCPOS.BOLD_OFF);
  addLine('==========================================');

  if (data.notes && data.notes.trim()) {
    addLine(`Note: "${data.notes.trim()}"`);
    addLine('------------------------------------------');
  }

  // 7. Footer Message (Centered, Custom per restaurant or default)
  const customFooterLines = (data.footerMessage || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const footerLines =
    customFooterLines.length > 0
      ? customFooterLines
      : ['Thank you for your visit!', 'We hope you enjoyed your meal.', 'Please visit us again!'];

  addRaw(ESCPOS.ALIGN_CENTER);
  addLine('');
  footerLines.forEach((line, idx) => {
    if (idx === 0) addRaw(ESCPOS.BOLD_ON);
    addLine(line);
    if (idx === 0) addRaw(ESCPOS.BOLD_OFF);
  });
  addLine('');

  // 8. Cut & Feed Lines
  addRaw(ESCPOS.FEED_LINES(4));
  addRaw(ESCPOS.PAPER_CUT_FULL);

  return Buffer.concat(parts);
}

/**
 * @deprecated Windows Print Spooler has been completely disabled to prevent USB port lockouts and delayed queues.
 * Use direct browser Web Bluetooth / Web Serial printing or the dedicated Print Agent.
 */
export async function sendRawPrintToWindowsPrinter(
  _printerName: string,
  _bytes: Buffer,
  _docName = 'QDINE KOT'
): Promise<{ success: boolean; error?: string }> {
  return {
    success: false,
    error: 'Windows Print Spooler has been disabled. Printing is routed directly to hardware in browser or print agent.',
  };
}

