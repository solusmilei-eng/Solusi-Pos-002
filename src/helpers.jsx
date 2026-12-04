import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  RefreshCw, Sun, Moon, Lock, LogOut,
  Wifi, WifiOff, CloudUpload
} from 'lucide-react';
import { db, doc, collection, addDoc, runTransaction, serverTimestamp } from './firebase';

export const formatRupiah = (num) => {
  const val = Number(num) || 0;
  return 'Rp ' + val.toLocaleString('id-ID');
};

export const getTodayYYMMDD = (businessDateStr) => {
  if (businessDateStr && businessDateStr.length === 10) {
    return businessDateStr.slice(2, 4) + businessDateStr.slice(5, 7) + businessDateStr.slice(8, 10);
  }
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
};

export const getLocalTodayISO = () => {
  const d = new Date();
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().split('T')[0];
};

export const formatDateTime = (ts) => {
  if (!ts) return '-';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleString('id-ID', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
};

// Memecah tanggal menjadi 3 kolom terpisah: { Tanggal, Bulan, Tahun }
export const splitDateDMY = (dateInput) => {
  if (!dateInput) {
    const now = new Date();
    return {
      Tanggal: String(now.getDate()).padStart(2, '0'),
      Bulan: String(now.getMonth() + 1).padStart(2, '0'),
      Tahun: String(now.getFullYear())
    };
  }
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateInput)) {
    return {
      Tanggal: dateInput.slice(8, 10),
      Bulan: dateInput.slice(5, 7),
      Tahun: dateInput.slice(0, 4)
    };
  }
  const d = dateInput?.toDate ? dateInput.toDate() : new Date(dateInput);
  if (isNaN(d.getTime())) return { Tanggal: '-', Bulan: '-', Tahun: '-' };
  return {
    Tanggal: String(d.getDate()).padStart(2, '0'),
    Bulan: String(d.getMonth() + 1).padStart(2, '0'),
    Tahun: String(d.getFullYear())
  };
};

// Ekspor Excel Standar Hitam-Putih Tanpa Warna Lain
export const exportMonochromeXLS = ({ rows, sheetName = 'Laporan', fileName = 'Laporan_RajaRasa.xlsx', colWidths = [] }) => {
  const safeRows = rows && rows.length > 0 ? rows : [{ Info: 'Tidak ada data' }];
  const ws = XLSX.utils.json_to_sheet(safeRows);

  // Set lebar kolom otomatis agar rapi & terbaca jelas saat dicetak hitam-putih
  if (colWidths.length > 0) {
    ws['!cols'] = colWidths.map((wch) => ({ wch }));
  } else {
    const keys = Object.keys(safeRows[0]);
    ws['!cols'] = keys.map((k) => {
      const maxLen = Math.max(
        k.length,
        ...safeRows.map((r) => String(r[k] ?? '').length)
      );
      return { wch: Math.min(Math.max(maxLen + 4, 10), 42) };
    });
  }

  // Pastikan seluruh sel murni hitam-putih tanpa warna fill/shading
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
  for (let R = range.s.r; R <= range.e.r; ++R) {
    for (let C = range.s.c; C <= range.e.c; ++C) {
      const addr = XLSX.utils.encode_cell({ r: R, c: C });
      if (!ws[addr]) continue;
      ws[addr].s = {
        font: { name: 'Calibri', sz: 11, bold: R === 0, color: { rgb: '000000' } },
        alignment: { vertical: 'center', horizontal: R === 0 ? 'center' : 'left' }
      };
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
};

// Ekspor Master Menu 5 Kolom Persis (Hitam-Putih)
export const exportMenuMasterXLS = (menus = [], fileName = 'Master_Menu_RajaRasa.xlsx') => {
  const sorted = sortMenusByOrder(menus);
  const rows = sorted.map((m, idx) => ({
    'No Urut': Number(m.sortOrder ?? m.noUrut ?? idx + 1),
    'Kode Menu': m.code || m.id || '',
    'Nama Menu': m.name || '',
    'Kamar/Kategori': m.category || 'UMUM',
    'Harga (Rp)': Number(m.price || 0)
  }));

  exportMonochromeXLS({
    rows: rows.length > 0 ? rows : [
      { 'No Urut': 1, 'Kode Menu': 'SNK01', 'Nama Menu': 'Bakwan Ranjau', 'Kamar/Kategori': 'SNACK', 'Harga (Rp)': 15000 }
    ],
    sheetName: 'Master Menu',
    fileName,
    colWidths: [10, 14, 34, 20, 15]
  });
};

// Impor Master Menu dari File Excel 5 Kolom
export const parseMenuMasterXLS = async (file) => {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

  const parsed = [];
  rawRows.forEach((row, index) => {
    const norm = {};
    Object.keys(row).forEach((k) => {
      norm[k.trim().toLowerCase()] = row[k];
    });

    const sortOrder = Number(norm['no urut'] ?? norm['nourut'] ?? norm['no'] ?? index + 1) || (index + 1);
    const code = String(norm['kode menu'] ?? norm['kodemenu'] ?? norm['kode'] ?? '').trim().toUpperCase();
    const name = String(norm['nama menu'] ?? norm['namamenu'] ?? norm['nama'] ?? '').trim();
    const category = String(norm['kamar/kategori'] ?? norm['kategori'] ?? norm['kamar'] ?? 'UMUM').trim().toUpperCase();
    const rawPrice = String(norm['harga (rp)'] ?? norm['harga'] ?? 0).replace(/[^0-9.-]/g, '');
    const price = Number(rawPrice) || 0;

    if (code && name) {
      parsed.push({
        sortOrder,
        code,
        name,
        category: category || 'UMUM',
        price
      });
    }
  });

  return parsed;
};

// Pengurutan Menu berdasarkan No Urut dari XLS (1 di kiri atas, dst.)
export const sortMenusByOrder = (menus = []) => {
  return [...menus].sort((a, b) => {
    const orderA = Number(a.sortOrder ?? a.noUrut ?? 9999);
    const orderB = Number(b.sortOrder ?? b.noUrut ?? 9999);
    if (orderA !== orderB) return orderA - orderB;
    return String(a.code || a.name || '').localeCompare(String(b.code || b.name || ''), 'id');
  });
};

// Generator Token 4-Digit Random untuk Otorisasi Kasbon
export const generateRandom4DigitToken = () => {
  return String(Math.floor(1000 + Math.random() * 9000));
};

export const SolusiLogo = ({ size = "md" }) => {
  const dims = size === "lg" ? "w-11 h-11" : "w-9 h-9";
  const textCls = size === "lg" ? "text-2xl" : "text-xl";
  return (
    <div className="flex items-center gap-2.5 select-none group">
      <div className={`${dims} rounded-2xl bg-gradient-to-br from-blue-500 via-brand-600 to-indigo-700 flex items-center justify-center shadow-lg shadow-blue-600/25 ring-1 ring-white/40 text-white shrink-0 transition-transform duration-300 group-hover:scale-105`}>
        <svg viewBox="0 0 36 36" fill="none" className="w-6 h-6">
          <path d="M9 12C9 9.79086 10.7909 8 13 8H23C25.2091 8 27 9.79086 27 12C27 14.2091 25.2091 16 23 16H13C10.7909 16 9 17.7909 9 20C9 22.2091 10.7909 24 13 24H23C25.2091 24 27 22.2091 27 20" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round"/>
          <circle cx="25" cy="27" r="3" fill="#93C5FD"/>
        </svg>
      </div>
      <div className="leading-tight">
        <span className={`${textCls} font-extrabold tracking-tight bg-gradient-to-r from-brand-700 to-indigo-600 dark:from-brand-300 dark:to-indigo-300 bg-clip-text text-transparent`}>
          Solusi<span className="text-brand-500">.id</span>
        </span>
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">FnB POS System</p>
      </div>
    </div>
  );
};

export const DEFAULT_SETTINGS = {
  outletCode: "01",
  businessName: "Raja Rasa - Solusi.id POS",
  address: "Jl. Asia Afrika No. 88, Bandung",
  phone: "0812-3456-7890",
  receiptFooter: "Terima kasih atas kunjungan Anda!\nSimpan struk ini sebagai bukti pembayaran.",
  managerAuthPin: "1240",
  voidApprovalLimit: 100000,
  taxEnabled: false,
  taxPercent: 11,
  serviceChargePercent: 5,
  defaultDiscountPercent: 0,
  paymentMethods: { cash: true, qris: true, transfer: true, card: false },
  banks: [
    "BCA - 1234567890 (PT Solusi Kuliner)",
    "Mandiri - 0987654321 (PT Solusi Kuliner)",
    "BRI - 1122334455 (PT Solusi Kuliner)",
    "BNI - 5566778899 (PT Solusi Kuliner)"
  ],
  kitchenSoundEnabled: true,
  lastAutoBackup: null
};

export const DEFAULT_USERS = [
  { id: "usr_kasir_1", name: "Kasir 1 (Rina)", role: "kasir", pin: "1234", active: true, failedAttempts: 0, locked: false },
  { id: "usr_kasir_2", name: "Kasir 2 (Budi)", role: "kasir", pin: "1234", active: true, failedAttempts: 0, locked: false },
  { id: "usr_manager_1", name: "Manager Outlet", role: "manager", pin: "1240", active: true, failedAttempts: 0, locked: false },
  { id: "usr_kitchen_1", name: "Kitchen Utama", role: "kitchen", pin: "4321", active: true, failedAttempts: 0, locked: false }
];

export const DEFAULT_CATEGORIES = ["SNACK", "TAMBAHAN", "RICE BOWL", "BEBEK", "PAKET AYAM", "AYAM"];

export const DEFAULT_TABLES = [
  { id: "T01", name: "Meja 01", area: "Indoor" },
  { id: "T02", name: "Meja 02", area: "Indoor" },
  { id: "T03", name: "Meja 03", area: "Indoor" },
  { id: "T04", name: "Meja 04", area: "Outdoor" },
  { id: "T05", name: "Meja 05", area: "Outdoor" },
  { id: "T06", name: "VIP 01", area: "VIP" }
];

export const DEFAULT_MENUS = [
  { id: "SNK01", sortOrder: 1, code: "SNK01", name: "Bakwan Ranjau", category: "SNACK", price: 15000, hpp: 6000, soldOut: false, active: true },
  { id: "SNK02", sortOrder: 2, code: "SNK02", name: "Kentang Goreng", category: "SNACK", price: 15000, hpp: 6000, soldOut: false, active: true },
  { id: "RCB01", sortOrder: 3, code: "RCB01", name: "Rice Bowl Chicken Blackpepper", category: "RICE BOWL", price: 25000, hpp: 11000, soldOut: false, active: true },
  { id: "NLB02", sortOrder: 4, code: "NLB02", name: "Bebek Goreng Plus Nasi", category: "BEBEK", price: 45000, hpp: 20000, soldOut: false, active: true },
  { id: "AYM02", sortOrder: 5, code: "AYM02", name: "Ayam Goreng Plus Nasi", category: "PAKET AYAM", price: 30000, hpp: 13000, soldOut: false, active: true },
  { id: "OLA01", sortOrder: 6, code: "OLA01", name: "Ayam Goreng Bawang Putih", category: "AYAM", price: 55000, hpp: 24000, soldOut: false, active: true }
];

export async function generateServerTransactionCode(prefix, businessDateStr, outletCode = "01") {
  const yymmdd = getTodayYYMMDD(businessDateStr);
  const counterId = `${prefix}_${yymmdd}_${outletCode}`;
  const counterRef = doc(db, "counters", counterId);

  const seq = await runTransaction(db, async (tx) => {
    const snap = await tx.get(counterRef);
    let nextSeq = 1;
    if (snap.exists()) {
      nextSeq = (snap.data().seq || 0) + 1;
    }
    tx.set(counterRef, { seq: nextSeq, updatedAt: serverTimestamp() }, { merge: true });
    return nextSeq;
  });

  const seqStr = String(seq).padStart(4, "0");
  const outStr = String(outletCode).padStart(2, "0");
  return `${prefix}${yymmdd}${seqStr}${outStr}`;
}

export async function writeAuditLog({ user, action, target, reason = "-", details = {} }) {
  try {
    await addDoc(collection(db, "audit_logs"), {
      userId: user?.id || "system",
      userName: user?.name || "System",
      userRole: user?.role || "system",
      action,
      target,
      reason,
      details,
      createdAt: serverTimestamp(),
      clientTime: new Date().toISOString()
    });
  } catch (e) {
    console.error("Audit log gagal dicatat:", e);
  }
}

// Builder Teks Struk Universal (Penjualan TRX & Pembelian TRXPL)
export const buildUniversalReceiptText = ({
  type = "sale", // "sale" | "purchase"
  record,
  settings = DEFAULT_SETTINGS,
  isReprint = false
}) => {
  const line = "--------------------------------";
  const headerName = (settings?.businessName || "RAJA RASA POS").toUpperCase();
  const address = settings?.address || "";
  const phone = settings?.phone || "";
  const code = record?.transactionCode || record?.code || record?.id || "-";
  const timeStr = formatDateTime(record?.createdAt || record?.clientTime);
  const staff = record?.cashierName || record?.createdByName || record?.userName || "-";

  let out = `${headerName}\n`;
  if (address) out += `${address}\n`;
  if (phone) out += `Telp: ${phone}\n`;
  out += `${line}\n`;
  if (isReprint) {
    out += `*** COPY / CETAK ULANG ***\n`;
  }

  if (type === "purchase") {
    const payMethod = record?.paymentMethod === "transfer"
      ? `Transfer (${record?.bankAccount || "Bank"})`
      : "Tunai (Laci Kasir)";
    const qty = Number(record?.qty || 1);
    const unitPrice = Number(record?.unitPrice ?? record?.amount ?? 0);
    const total = Number(record?.totalAmount ?? record?.amount ?? (qty * unitPrice));

    out += `BUKTI PEMBELIAN BARANG\n`;
    out += `No     : ${code}\n`;
    out += `Waktu  : ${timeStr}\n`;
    out += `Petugas: ${staff}\n`;
    if (record?.supplier) out += `Toko   : ${record.supplier}\n`;
    out += `${line}\n`;
    out += `${record?.itemName || record?.name || "Pembelian Barang"}\n`;
    if (record?.itemCode) out += `Kode   : ${record.itemCode}\n`;
    out += `${qty} x ${formatRupiah(unitPrice)} = ${formatRupiah(total)}\n`;
    if (record?.notes) out += `Ket    : ${record.notes}\n`;
    out += `${line}\n`;
    out += `TOTAL  : ${formatRupiah(total)}\n`;
    out += `BAYAR  : ${payMethod}\n`;
    out += `${line}\n`;
    out += `Dokumen Internal Operasional\n`;
    return out;
  }

  // Default: Struk Penjualan (TRX)
  const items = record?.items || [];
  const subtotal = Number(record?.subtotal ?? record?.total ?? 0);
  const discount = Number(record?.discountAmount ?? 0);
  const tax = Number(record?.taxAmount ?? 0);
  const service = Number(record?.serviceAmount ?? 0);
  const total = Number(record?.total ?? subtotal);
  const paid = Number(record?.cashReceived ?? record?.amountPaid ?? total);
  const change = Math.max(0, paid - total);

  out += `No     : ${code}\n`;
  out += `Waktu  : ${timeStr}\n`;
  out += `Kasir  : ${staff}\n`;
  if (record?.tableName) out += `Meja   : ${record.tableName}\n`;
  if (record?.customerName) out += `Tamu   : ${record.customerName}\n`;
  out += `${line}\n`;
  items.forEach((it) => {
    const q = Number(it.qty || 1);
    const p = Number(it.price || 0);
    out += `${it.name}\n`;
    out += `  ${q} x ${formatRupiah(p)} = ${formatRupiah(q * p)}\n`;
    if (it.note) out += `  * ${it.note}\n`;
  });
  out += `${line}\n`;
  if (discount > 0) out += `Diskon : -${formatRupiah(discount)}\n`;
  if (service > 0) out += `Service: ${formatRupiah(service)}\n`;
  if (tax > 0) out += `Pajak  : ${formatRupiah(tax)}\n`;
  out += `TOTAL  : ${formatRupiah(total)}\n`;
  out += `METODE : ${(record?.paymentMethod || "CASH").toUpperCase()}\n`;
  if ((record?.paymentMethod || "").toLowerCase() === "cash") {
    out += `TUNAI  : ${formatRupiah(paid)}\n`;
    out += `KEMBALI: ${formatRupiah(change)}\n`;
  }
  out += `${line}\n`;
  out += `${settings?.receiptFooter || "Terima kasih atas kunjungan Anda!"}\n`;
  return out;
};

class ThermalPrinterService {
  constructor() {
    this.btDevice = null;
    this.btCharacteristic = null;
  }

  async connectBluetooth() {
    if (!navigator.bluetooth) {
      throw new Error("Browser/perangkat ini tidak mendukung Web Bluetooth. Gunakan Chrome di Android/Desktop atau mode Sistem/LAN.");
    }
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2']
    });
    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();
    for (const service of services) {
      const chars = await service.getCharacteristics();
      for (const char of chars) {
        if (char.properties.write || char.properties.writeWithoutResponse) {
          this.btDevice = device;
          this.btCharacteristic = char;
          return device.name || "Printer Thermal BT";
        }
      }
    }
    throw new Error("Karakteristik tulis ESC/POS tidak ditemukan pada perangkat Bluetooth ini.");
  }

  async printRawText(text) {
    if (!this.btCharacteristic) {
      throw new Error("Printer Bluetooth belum terhubung.");
    }
    const encoder = new TextEncoder();
    const initCmd = new Uint8Array([0x1B, 0x40]);
    const feedCut = new Uint8Array([0x0A, 0x0A, 0x0A, 0x1D, 0x56, 0x00]);
    const bodyBytes = encoder.encode(text);

    const fullPayload = new Uint8Array(initCmd.length + bodyBytes.length + feedCut.length);
    fullPayload.set(initCmd, 0);
    fullPayload.set(bodyBytes, initCmd.length);
    fullPayload.set(feedCut, initCmd.length + bodyBytes.length);

    const chunkSize = 100;
    for (let i = 0; i < fullPayload.length; i += chunkSize) {
      const chunk = fullPayload.slice(i, i + chunkSize);
      if (this.btCharacteristic.properties.writeWithoutResponse) {
        await this.btCharacteristic.writeValueWithoutResponse(chunk);
      } else {
        await this.btCharacteristic.writeValue(chunk);
      }
    }
  }

  // Jalur Cetak Universal: Bluetooth jika terhubung, atau fallback ke Browser/Thermal 58mm
  async printSmart(text, setThermalPreviewFn) {
    if (this.btCharacteristic) {
      await this.printRawText(text);
      return "bluetooth";
    }
    if (typeof setThermalPreviewFn === "function") {
      setThermalPreviewFn(text);
      setTimeout(() => window.print(), 180);
      return "browser";
    }
    const printEl = document.getElementById("thermal-print-area");
    if (printEl) {
      printEl.innerText = text;
      setTimeout(() => window.print(), 150);
      return "browser";
    }
    throw new Error("Area cetak tidak tersedia.");
  }
}

export const printerEngine = new ThermalPrinterService();

export function SharedHeader({
  currentUser, roleTitle, activeShift,
  darkMode, setDarkMode, isOnline, hasPendingSync,
  onRefreshData, onLockScreen, onLogout
}) {
  const [isSpinning, setIsSpinning] = useState(false);

  const handleRefreshClick = () => {
    setIsSpinning(true);
    if (onRefreshData) onRefreshData();
    setTimeout(() => setIsSpinning(false), 650);
  };

  return (
    <header className="sticky top-0 z-30 glass-header dark:bg-slate-900/75 dark:backdrop-blur-xl dark:border-slate-800/80 px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 transition-all duration-300">
      <div className="flex items-center gap-3 min-w-0">
        <SolusiLogo size="sm" />
        <div className="hidden sm:block h-7 w-px bg-gradient-to-b from-transparent via-slate-300 to-transparent dark:via-slate-700"></div>
        <div className="truncate">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-gradient-to-r from-brand-500/15 to-indigo-500/15 text-brand-700 dark:text-brand-300 ring-1 ring-brand-500/25">
            {roleTitle}
          </span>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate mt-0.5">
            {currentUser?.name} {activeShift ? `• Shift: ${activeShift.businessDate}` : ""}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Status Sinkronisasi Glass Pill */}
        <div
          title={isOnline ? "Terhubung ke Cloud Firebase" : "Offline: Data tersimpan lokal & akan tersinkronisasi saat online"}
          className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 backdrop-blur-md border shadow-sm transition-all ${
            !isOnline
              ? "bg-red-500/10 text-red-700 border-red-300/60 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800"
              : hasPendingSync
              ? "bg-amber-500/10 text-amber-700 border-amber-300/60 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
              : "bg-emerald-500/10 text-emerald-700 border-emerald-300/60 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
          }`}
        >
          <span className="relative flex h-2 w-2">
            <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${!isOnline ? "bg-red-400" : hasPendingSync ? "bg-amber-400" : "bg-emerald-400"}`}></span>
            <span className={`relative inline-flex rounded-full h-2 w-2 ${!isOnline ? "bg-red-500" : hasPendingSync ? "bg-amber-500" : "bg-emerald-500"}`}></span>
          </span>
          {!isOnline ? <WifiOff className="w-3.5 h-3.5" /> : hasPendingSync ? <CloudUpload className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 hidden sm:inline" />}
          <span className="hidden md:inline">
            {!isOnline ? "Terputus (Lokal)" : hasPendingSync ? "Sync Tertunda" : "Tersinkronisasi"}
          </span>
        </div>

        {/* Tombol Refresh Modern dengan Animasi Putar */}
        <button
          onClick={handleRefreshClick}
          title="Refresh Data Tanpa Keluar"
          className="glass-btn dark:bg-slate-800/80 dark:border-slate-700/80 dark:text-slate-200 p-2 rounded-xl text-slate-700 hover:text-brand-600 hover:border-brand-300"
        >
          <RefreshCw className={`w-4 h-4 transition-transform duration-500 ${isSpinning ? "rotate-360 text-brand-600" : ""}`} />
        </button>

        {/* Tombol Dark / Light Mode */}
        <button
          onClick={() => setDarkMode(!darkMode)}
          title="Ubah Dark / Light Mode"
          className="glass-btn dark:bg-slate-800/80 dark:border-slate-700/80 dark:text-slate-200 p-2 rounded-xl text-slate-700 hover:text-indigo-600 hover:border-indigo-300"
        >
          {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
        </button>

        {/* Tombol Kunci Layar */}
        <button
          onClick={onLockScreen}
          title="Kunci Layar"
          className="px-3 py-2 rounded-xl bg-amber-500/12 hover:bg-amber-500/20 backdrop-blur-md dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800 text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all hover:-translate-y-0.5 active:scale-95"
        >
          <Lock className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Kunci</span>
        </button>

        {/* Tombol Keluar */}
        <button
          onClick={onLogout}
          title="Logout Akun"
          className="px-3 py-2 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 backdrop-blur-md dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 border border-rose-300/70 dark:border-rose-800 text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all hover:-translate-y-0.5 active:scale-95"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Keluar</span>
        </button>
      </div>
    </header>
  );
}
