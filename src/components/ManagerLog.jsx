import React, { useState, useEffect, useMemo, useRef } from 'react';
import { jsPDF } from 'jspdf';
import 'jspdf-autotable';
import {
  LayoutDashboard, ShoppingBag, History, UtensilsCrossed, Settings,
  UserCheck, Wallet, KeyRound, Printer, Download, Upload,
  X, Pencil, Trash2, AlertTriangle
} from 'lucide-react';
import { db, collection, doc, setDoc, addDoc, updateDoc, deleteDoc, serverTimestamp } from '../firebase';
import {
  SharedHeader, formatRupiah, getLocalTodayISO, formatDateTime,
  generateServerTransactionCode, writeAuditLog, splitDateDMY,
  exportMonochromeXLS, exportMenuMasterXLS, parseMenuMasterXLS,
  sortMenusByOrder, generateRandom4DigitToken, buildUniversalReceiptText,
  printerEngine
} from '../helpers';

export default function ManagerLog({
  currentUser, users, settings, menus, categories, tables,
  orders, purchases, shifts, kitchenTickets, auditLogs, correctionRequests, archivedOrders,
  attendances = [], kasbonTokens = [], kasbons = [],
  activeShift, darkMode, setDarkMode, isOnline, hasPendingSync,
  onRefreshData, onLockScreen, onLogout, showToast
}) {
  const [subTab, setSubTab] = useState("dashboard");

  // Filter Laporan & History
  const [filterStartDate, setFilterStartDate] = useState(getLocalTodayISO());
  const [filterEndDate, setFilterEndDate] = useState(getLocalTodayISO());
  const [filterStartHour, setFilterStartHour] = useState("00:00");
  const [filterEndHour, setFilterEndHour] = useState("23:59");
  const [filterCategory, setFilterCategory] = useState("Semua");
  const [filterCashier, setFilterCashier] = useState("Semua");
  const [filterMethod, setFilterMethod] = useState("Semua");
  const [filterStatus, setFilterStatus] = useState("Semua");

  // Pembelian Barang Manager (Cash Laci vs Transfer Bank)
  const [buyName, setBuyName] = useState("");
  const [buyCode, setBuyCode] = useState("");
  const [buyQty, setBuyQty] = useState("1");
  const [buyPrice, setBuyPrice] = useState("");
  const [buySupplier, setBuySupplier] = useState("");
  const [buyPaymentMethod, setBuyPaymentMethod] = useState("cash");
  const [buyBank, setBuyBank] = useState(settings.banks?.[0] || "");
  const [buyNotes, setBuyNotes] = useState("");
  const [buyDate, setBuyDate] = useState(activeShift?.businessDate || getLocalTodayISO());
  const [buyLoading, setBuyLoading] = useState(false);

  // Absensi Manual & Rekap Manager
  const [manAttUserId, setManAttUserId] = useState(users[0]?.id || "");
  const [manAttDate, setManAttDate] = useState(getLocalTodayISO());
  const [manAttTime, setManAttTime] = useState("08:00");
  const [manAttType, setManAttType] = useState("check_in");
  const [manAttStatus, setManAttStatus] = useState("Hadir");
  const [manAttNotes, setManAttNotes] = useState("");
  const [manAttLoading, setManAttLoading] = useState(false);

  // Kasbon & Generator Token 4-Digit Random
  const [tokEmployeeId, setTokEmployeeId] = useState("");
  const [tokMaxAmount, setTokMaxAmount] = useState("");
  const [tokNote, setTokNote] = useState("");
  const [tokGenerating, setTokGenerating] = useState(false);
  const [repayTargetKasbon, setRepayTargetKasbon] = useState(null);
  const [repayAmountInput, setRepayAmountInput] = useState("");

  // Kelola Menu & Impor/Ekspor XLS 5 Kolom
  const [menuModalOpen, setMenuModalOpen] = useState(false);
  const [editingMenu, setEditingMenu] = useState(null);
  const [menuForm, setMenuForm] = useState({ sortOrder: 1, code: "", name: "", category: categories[0] || "UMUM", price: "", hpp: "", active: true });
  const [menuAuthPin, setMenuAuthPin] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [importingMenuXls, setImportingMenuXls] = useState(false);
  const menuFileInputRef = useRef(null);

  // Kelola Bisnis
  const [bizTab, setBizTab] = useState("usaha");
  const [bizForm, setBizForm] = useState({ ...settings });
  const [newBankInput, setNewBankInput] = useState("");
  const [newTableName, setNewTableName] = useState("");
  const [newTableArea, setNewTableArea] = useState("Indoor");

  const [targetPinUserId, setTargetPinUserId] = useState(currentUser.id);
  const [oldPinConfirm, setOldPinConfirm] = useState("");
  const [newPinValue, setNewPinValue] = useState("");

  const [newUserName, setNewUserName] = useState("");
  const [newUserRole, setNewUserRole] = useState("kasir");
  const [newUserPin, setNewUserPin] = useState("");

  // Edit Nama / Role / Status Akun (Kasir, Manager, Kitchen)
  const [editingUserObj, setEditingUserObj] = useState(null);
  const [editUserForm, setEditUserForm] = useState({ name: "", role: "kasir", active: true });
  const [editUserSaving, setEditUserSaving] = useState(false);

  // Reset Semua Data Operasional (Semua Log)
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetPinInput, setResetPinInput] = useState("");
  const [resetConfirmWord, setResetConfirmWord] = useState("");
  const [resetLoading, setResetLoading] = useState(false);

  // Modal Preview & Reprint Struk (Penjualan / Pembelian)
  const [reprintPreview, setReprintPreview] = useState(null);

  useEffect(() => {
    setBizForm({ ...settings });
    if (settings.banks?.length > 0 && !buyBank) {
      setBuyBank(settings.banks[0]);
    }
  }, [settings]);

  useEffect(() => {
    if (!manAttUserId && users.length > 0) {
      setManAttUserId(users[0].id);
    }
  }, [users, manAttUserId]);

  const sortedMenusList = useMemo(() => sortMenusByOrder(menus), [menus]);

  const filteredOrders = useMemo(() => {
    return orders.filter(o => {
      const bDate = o.businessDate || (o.clientCreatedAt ? o.clientCreatedAt.slice(0, 10) : "");
      if (filterStartDate && bDate < filterStartDate) return false;
      if (filterEndDate && bDate > filterEndDate) return false;

      if (o.clientCreatedAt) {
        const timePart = new Date(o.clientCreatedAt).toTimeString().slice(0, 5);
        if (timePart < filterStartHour || timePart > filterEndHour) return false;
      }
      if (filterCashier !== "Semua" && o.cashierId !== filterCashier) return false;
      if (filterStatus !== "Semua") {
        if (filterStatus === "void" && o.orderStatus !== "void") return false;
        if (filterStatus === "paid" && (o.paymentStatus !== "paid" || o.orderStatus === "void")) return false;
        if (filterStatus === "unpaid" && (o.paymentStatus !== "unpaid" || o.orderStatus === "void")) return false;
      }
      if (filterMethod !== "Semua") {
        const hasMethod = (o.payments || []).some(p => p.method === filterMethod);
        if (!hasMethod) return false;
      }
      if (filterCategory !== "Semua") {
        const hasCat = (o.items || []).some(it => {
          const m = menus.find(mn => mn.id === it.menuId);
          return m?.category === filterCategory;
        });
        if (!hasCat) return false;
      }
      return true;
    });
  }, [orders, filterStartDate, filterEndDate, filterStartHour, filterEndHour, filterCashier, filterStatus, filterMethod, filterCategory, menus]);

  const dashboardStats = useMemo(() => {
    const realized = filteredOrders.filter(o => o.paymentStatus === "paid" && o.orderStatus !== "void");
    const unpaidOpen = filteredOrders.filter(o => o.paymentStatus === "unpaid" && o.orderStatus !== "void");
    const voided = filteredOrders.filter(o => o.orderStatus === "void");

    let netRevenue = 0;
    let totalDiscount = 0;
    let totalEstimatedHpp = 0;
    const byMethod = { cash: 0, qris: 0, transfer: 0, card: 0 };
    const hourlySales = Array(24).fill(0);
    const dailySalesMap = {};
    const menuPerfMap = {};
    let totalServiceDurationMin = 0;
    let serviceDurationCount = 0;

    realized.forEach(o => {
      netRevenue += Number(o.grandTotal || 0);
      totalDiscount += Number(o.discountAmount || 0);

      (o.payments || []).forEach(p => {
        if (byMethod[p.method] !== undefined) byMethod[p.method] += Number(p.amount || 0);
      });
      if (o.changeAmount > 0) byMethod.cash = Math.max(0, byMethod.cash - Number(o.changeAmount));

      const dKey = o.businessDate || "Unknown";
      dailySalesMap[dKey] = (dailySalesMap[dKey] || 0) + Number(o.grandTotal || 0);

      if (o.clientCreatedAt) {
        const hr = new Date(o.clientCreatedAt).getHours();
        hourlySales[hr] += Number(o.grandTotal || 0);
      }

      if (o.createdAt && o.paidAt) {
        const t1 = o.createdAt.toDate ? o.createdAt.toDate().getTime() : new Date(o.createdAt).getTime();
        const t2 = o.paidAt.toDate ? o.paidAt.toDate().getTime() : new Date(o.paidAt).getTime();
        if (t2 >= t1) {
          totalServiceDurationMin += (t2 - t1) / 60000;
          serviceDurationCount++;
        }
      }

      (o.items || []).forEach(it => {
        const menuObj = menus.find(m => m.id === it.menuId);
        const unitHpp = it.hpp !== undefined ? Number(it.hpp) : Number(menuObj?.hpp || 0);
        totalEstimatedHpp += unitHpp * Number(it.qty || 1);

        if (!menuPerfMap[it.name]) menuPerfMap[it.name] = { name: it.name, qty: 0, revenue: 0 };
        menuPerfMap[it.name].qty += Number(it.qty || 1);
        menuPerfMap[it.name].revenue += Number(it.price || 0) * Number(it.qty || 1);
      });
    });

    const grossProfit = netRevenue - totalEstimatedHpp;
    const grossMarginPct = netRevenue > 0 ? ((grossProfit / netRevenue) * 100).toFixed(1) : "0.0";
    const avgOrderValue = realized.length > 0 ? Math.round(netRevenue / realized.length) : 0;
    const avgServiceMinutes = serviceDurationCount > 0 ? (totalServiceDurationMin / serviceDurationCount).toFixed(1) : "0.0";

    const doneTickets = kitchenTickets.filter(t => t.kitchenStatus === "done" && t.createdAt && t.doneAt);
    let kdsTotalMin = 0;
    doneTickets.forEach(t => {
      const s = t.createdAt.toDate ? t.createdAt.toDate().getTime() : new Date(t.createdAt).getTime();
      const e = t.doneAt.toDate ? t.doneAt.toDate().getTime() : new Date(t.doneAt).getTime();
      if (e >= s) kdsTotalMin += (e - s) / 60000;
    });
    const avgKdsMinutes = doneTickets.length > 0 ? (kdsTotalMin / doneTickets.length).toFixed(1) : "0.0";

    const activeOpenBills = orders.filter(o => o.orderType === "dine_in" && o.paymentStatus === "unpaid" && o.orderStatus !== "void");
    const occupiedCount = new Set(activeOpenBills.map(o => o.tableId).filter(Boolean)).size;
    const emptyTablesCount = Math.max(0, tables.length - occupiedCount);

    const menuRanking = Object.values(menuPerfMap).sort((a, b) => b.qty - a.qty);
    const topMenus = menuRanking.slice(0, 5);
    const bottomMenus = [...menuRanking].reverse().slice(0, 5);

    const periodPurchases = purchases.filter(p => {
      const d = p.businessDate || "";
      return (!filterStartDate || d >= filterStartDate) && (!filterEndDate || d <= filterEndDate);
    });
    const totalExpenses = periodPurchases.reduce((s, p) => s + Number(p.totalAmount ?? p.price ?? 0), 0);
    const cashExpenses = periodPurchases
      .filter(p => (p.paymentMethod || "cash") === "cash")
      .reduce((s, p) => s + Number(p.totalAmount ?? p.price ?? 0), 0);
    const bankExpenses = periodPurchases
      .filter(p => p.paymentMethod === "transfer")
      .reduce((s, p) => s + Number(p.totalAmount ?? p.price ?? 0), 0);

    const activeKasbonBalance = kasbons
      .filter(k => k.status !== "paid")
      .reduce((s, k) => s + Number(k.remainingAmount ?? k.amount ?? 0), 0);

    return {
      netRevenue, totalDiscount, totalEstimatedHpp, grossProfit, grossMarginPct,
      totalExpenses, cashExpenses, bankExpenses, activeKasbonBalance,
      byMethod, realizedCount: realized.length,
      unpaidOpenCount: unpaidOpen.length,
      unpaidOpenValue: unpaidOpen.reduce((s, o) => s + Number(o.grandTotal || 0), 0),
      voidCount: voided.length,
      voidValue: voided.reduce((s, o) => s + Number(o.grandTotal || 0), 0),
      avgOrderValue, avgServiceMinutes, avgKdsMinutes,
      occupiedCount, emptyTablesCount, openBillCount: activeOpenBills.length,
      hourlySales,
      dailySales: Object.entries(dailySalesMap).sort((a, b) => a[0].localeCompare(b[0])),
      topMenus, bottomMenus
    };
  }, [filteredOrders, menus, kitchenTickets, orders, tables, purchases, kasbons, filterStartDate, filterEndDate]);

  // Pembelian Manager (Cash Laci vs Transfer Bank)
  const handleManagerPurchase = async (e) => {
    e.preventDefault();
    if (!buyName.trim() || !buyPrice) return;
    const qtyNum = Math.max(1, Number(buyQty) || 1);
    const unitPriceNum = Number(buyPrice) || 0;
    const totalAmount = qtyNum * unitPriceNum;

    setBuyLoading(true);
    try {
      const trxCode = await generateServerTransactionCode("TRXPL", buyDate, settings.outletCode);
      const payload = {
        transactionCode: trxCode,
        itemName: buyName.trim(),
        itemCode: buyCode.trim() || "EXP-MGR",
        qty: qtyNum,
        unitPrice: unitPriceNum,
        price: totalAmount,
        totalAmount,
        supplier: buySupplier.trim() || "-",
        paymentMethod: buyPaymentMethod,
        bankAccount: buyPaymentMethod === "transfer" ? (buyBank || settings.banks?.[0] || "-") : null,
        notes: buyNotes.trim(),
        businessDate: buyDate,
        shiftId: activeShift?.id || "manual",
        recordedById: currentUser.id,
        recordedByName: currentUser.name,
        recordedRole: "manager",
        createdAt: serverTimestamp(),
        clientCreatedAt: new Date().toISOString()
      };

      await addDoc(collection(db, "purchases"), payload);
      await writeAuditLog({
        user: currentUser,
        action: "MANAGER_PURCHASE",
        target: trxCode,
        reason: `${buyName.trim()} - ${formatRupiah(totalAmount)} (${buyPaymentMethod === "transfer" ? "Transfer" : "Cash Laci"})`
      });
      setBuyName(""); setBuyCode(""); setBuyQty("1"); setBuyPrice(""); setBuySupplier(""); setBuyNotes("");
      showToast(`Pembelian ${trxCode} berhasil dicatat!`, "success");
    } catch (err) {
      showToast("Gagal mencatat pembelian: " + err.message, "error");
    } finally {
      setBuyLoading(false);
    }
  };

  // Ekspor XLS Hitam-Putih dengan 3 Kolom Tanggal (Tanggal | Bulan | Tahun)
  const exportTransactionsToXLS = () => {
    const salesRows = filteredOrders.map(o => {
      const dmy = splitDateDMY(o.businessDate || o.clientCreatedAt);
      const methodsStr = (o.payments || []).map(p => p.method.toUpperCase()).join(", ") || "-";
      return {
        Jenis: "Penjualan",
        Kode_Transaksi: o.transactionCode,
        Tanggal: dmy.Tanggal,
        Bulan: dmy.Bulan,
        Tahun: dmy.Tahun,
        Jam_Input: o.clientCreatedAt ? new Date(o.clientCreatedAt).toTimeString().slice(0, 8) : "-",
        Petugas: o.cashierName,
        Keterangan: o.orderType === "dine_in" ? `Dine In (${o.tableName || "-"})` : "Take Away",
        Metode_Bayar: methodsStr,
        Subtotal: Number(o.subtotal || 0),
        Diskon: Number(o.discountAmount || 0),
        Service_Charge: Number(o.serviceChargeAmount || 0),
        Pajak: Number(o.taxAmount || 0),
        Total_Akhir: Number(o.grandTotal || 0),
        Status_Bayar: o.paymentStatus,
        Status_Order: o.orderStatus,
        Alasan_Void: o.voidReason || "-"
      };
    });

    const purchaseRows = purchases
      .filter(p => (!filterStartDate || p.businessDate >= filterStartDate) && (!filterEndDate || p.businessDate <= filterEndDate))
      .map(p => {
        const dmy = splitDateDMY(p.businessDate || p.clientCreatedAt);
        const total = Number(p.totalAmount ?? p.price ?? 0);
        return {
          Jenis: "Pembelian",
          Kode_Transaksi: p.transactionCode,
          Tanggal: dmy.Tanggal,
          Bulan: dmy.Bulan,
          Tahun: dmy.Tahun,
          Jam_Input: p.clientCreatedAt ? new Date(p.clientCreatedAt).toTimeString().slice(0, 8) : "-",
          Petugas: p.recordedByName,
          Keterangan: `${p.itemName} (${p.itemCode || "-"})`,
          Metode_Bayar: p.paymentMethod === "transfer" ? `TRANSFER (${p.bankAccount || "Bank"})` : "CASH LACI",
          Subtotal: total,
          Diskon: 0,
          Service_Charge: 0,
          Pajak: 0,
          Total_Akhir: total,
          Status_Bayar: "paid",
          Status_Order: "completed",
          Alasan_Void: "-"
        };
      });

    exportMonochromeXLS({
      rows: [...salesRows, ...purchaseRows],
      sheetName: "Transaksi_RajaRasa",
      fileName: `RajaRasa_Transaksi_${filterStartDate}_sd_${filterEndDate}.xlsx`
    });
    showToast("File Excel hitam-putih (3 kolom tanggal) berhasil diunduh.", "success");
  };

  // Ekspor XLS Hitam-Putih Absensi (Tanggal | Bulan | Tahun)
  const exportAttendancesToXLS = () => {
    const filteredAtt = attendances.filter(a => {
      const d = a.businessDate || (a.clientCreatedAt ? a.clientCreatedAt.slice(0, 10) : "");
      return (!filterStartDate || d >= filterStartDate) && (!filterEndDate || d <= filterEndDate);
    });
    const rows = filteredAtt.map(a => {
      const dmy = splitDateDMY(a.businessDate || a.clientCreatedAt);
      const timeStr = a.manualTime || (a.clientCreatedAt ? new Date(a.clientCreatedAt).toTimeString().slice(0, 8) : "-");
      return {
        Tanggal: dmy.Tanggal,
        Bulan: dmy.Bulan,
        Tahun: dmy.Tahun,
        Jam: timeStr,
        Nama_Karyawan: a.userName,
        Jabatan: (a.userRole || "-").toUpperCase(),
        Jenis_Log: a.type === "check_in" ? "Masuk" : a.type === "check_out" ? "Pulang" : "Manual",
        Status_Kehadiran: a.status || "Hadir",
        Sumber_Input: a.source === "manager_manual" ? "Manual Manager" : "Log Kasir",
        Dicatat_Oleh: a.recordedByName || "-",
        Catatan: a.notes || "-"
      };
    });

    exportMonochromeXLS({
      rows,
      sheetName: "Absensi_Karyawan",
      fileName: `RajaRasa_Absensi_${filterStartDate}_sd_${filterEndDate}.xlsx`
    });
    showToast("Laporan Absensi XLS (hitam-putih) diunduh.", "success");
  };

  // Ekspor XLS Hitam-Putih Kasbon (Tanggal | Bulan | Tahun)
  const exportKasbonsToXLS = () => {
    const rows = kasbons.map(k => {
      const dmy = splitDateDMY(k.businessDate || k.clientCreatedAt);
      return {
        Kode_Kasbon: k.transactionCode,
        Tanggal: dmy.Tanggal,
        Bulan: dmy.Bulan,
        Tahun: dmy.Tahun,
        Nama_Karyawan: k.employeeName,
        Jabatan: (k.employeeRole || "-").toUpperCase(),
        Sumber_Dana: k.source === "transfer" ? `Transfer (${k.bankAccount || "Bank"})` : "Cash Laci Kasir",
        Token_Otorisasi: k.tokenUsed || "-",
        Nominal_Kasbon: Number(k.amount || 0),
        Sudah_Dibayar: Number(k.paidAmount || 0),
        Sisa_Tagihan: Number(k.remainingAmount ?? k.amount ?? 0),
        Status: k.status === "paid" ? "LUNAS" : k.status === "partial" ? "CICIL" : "BELUM LUNAS",
        Catatan: k.notes || "-"
      };
    });

    exportMonochromeXLS({
      rows,
      sheetName: "Data_Kasbon",
      fileName: `RajaRasa_Kasbon_${getLocalTodayISO()}.xlsx`
    });
    showToast("Laporan Kasbon XLS (hitam-putih) diunduh.", "success");
  };

  // Ekspor & Impor Master Menu XLS 5 Kolom Persis
  const handleExportMenu5ColXLS = () => {
    exportMenuMasterXLS(sortedMenusList, `Master_Menu_RajaRasa_${getLocalTodayISO()}.xlsx`);
    showToast("Master Menu XLS (5 kolom, hitam-putih) berhasil diunduh.", "success");
  };

  const handleImportMenu5ColXLS = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingMenuXls(true);
    try {
      const parsedItems = await parseMenuMasterXLS(file);
      if (parsedItems.length === 0) {
        throw new Error("File Excel tidak berisi baris menu yang valid. Pastikan header 5 kolom: No Urut, Kode Menu, Nama Menu, Kamar/Kategori, Harga (Rp).");
      }

      const existingByCode = new Map(
        menus.map(m => [String(m.code || "").trim().toUpperCase(), m])
      );
      const discoveredCategories = new Set(categories);

      for (const item of parsedItems) {
        discoveredCategories.add(item.category);
        const existing = existingByCode.get(item.code);
        if (existing) {
          await updateDoc(doc(db, "menus", existing.id), {
            sortOrder: item.sortOrder,
            code: item.code,
            name: item.name,
            category: item.category,
            price: item.price,
            active: true,
            updatedAt: serverTimestamp()
          });
        } else {
          await setDoc(doc(db, "menus", item.code), {
            sortOrder: item.sortOrder,
            code: item.code,
            name: item.name,
            category: item.category,
            price: item.price,
            hpp: 0,
            soldOut: false,
            active: true,
            createdAt: serverTimestamp()
          });
        }
      }

      const updatedCategories = Array.from(discoveredCategories);
      if (updatedCategories.length !== categories.length) {
        await setDoc(doc(db, "config", "categories"), { list: updatedCategories });
      }

      await writeAuditLog({
        user: currentUser,
        action: "IMPORT_MENU_XLS",
        target: `${parsedItems.length} item menu`,
        reason: `Impor Master Menu dari file ${file.name}`
      });
      showToast(`${parsedItems.length} menu berhasil diimpor & urutan grid kasir diperbarui!`, "success");
    } catch (err) {
      showToast("Gagal impor XLS: " + err.message, "error");
    } finally {
      setImportingMenuXls(false);
      if (menuFileInputRef.current) menuFileInputRef.current.value = "";
    }
  };

  const exportMenusToPDF = () => {
    const docPdf = new jsPDF();
    docPdf.setFontSize(14);
    docPdf.text(`Daftar Menu - ${settings.businessName}`, 14, 16);
    docPdf.setFontSize(9);
    docPdf.text(`Dicetak pada: ${new Date().toLocaleString("id-ID")}`, 14, 22);

    docPdf.autoTable({
      startY: 28,
      head: [["No", "Kode", "Nama Menu", "Kategori", "Harga Jual", "Status"]],
      body: sortedMenusList.map((m, idx) => [
        m.sortOrder ?? idx + 1,
        m.code,
        m.name,
        m.category,
        formatRupiah(m.price),
        m.active !== false ? (m.soldOut ? "Sold Out" : "Aktif") : "Nonaktif"
      ])
    });
    docPdf.save(`RajaRasa_Daftar_Menu_${getLocalTodayISO()}.pdf`);
    showToast("Daftar menu PDF diunduh.", "success");
  };

  // Input Absensi Manual oleh Manager
  const handleManualAttendanceSubmit = async (e) => {
    e.preventDefault();
    const targetUsr = users.find(u => u.id === manAttUserId);
    if (!targetUsr) {
      showToast("Pilih karyawan terlebih dahulu.", "error");
      return;
    }
    setManAttLoading(true);
    try {
      const isoStamp = `${manAttDate}T${manAttTime || "08:00"}:00`;
      await addDoc(collection(db, "attendances"), {
        userId: targetUsr.id,
        userName: targetUsr.name,
        userRole: targetUsr.role,
        type: manAttType,
        status: manAttStatus,
        source: "manager_manual",
        businessDate: manAttDate,
        manualTime: manAttTime,
        recordedById: currentUser.id,
        recordedByName: currentUser.name,
        notes: manAttNotes.trim() || `Input manual Manager (${manAttStatus})`,
        createdAt: serverTimestamp(),
        clientCreatedAt: new Date(isoStamp).toISOString()
      });
      await writeAuditLog({
        user: currentUser,
        action: "MANUAL_ATTENDANCE",
        target: `${targetUsr.name} (${manAttDate})`,
        reason: `${manAttStatus} - ${manAttType === "check_in" ? "Masuk" : "Pulang"} jam ${manAttTime}`
      });
      setManAttNotes("");
      showToast(`Absensi manual ${targetUsr.name} (${manAttStatus}) tersimpan!`, "success");
    } catch (err) {
      showToast("Gagal menyimpan absensi manual: " + err.message, "error");
    } finally {
      setManAttLoading(false);
    }
  };

  // Generate Token 4-Digit Random untuk Kasbon
  const handleGenerateKasbonToken = async (e) => {
    e.preventDefault();
    setTokGenerating(true);
    try {
      const activeSet = new Set(kasbonTokens.filter(t => t.status === "active").map(t => t.token));
      let tokenStr = generateRandom4DigitToken();
      let guard = 0;
      while (activeSet.has(tokenStr) && guard < 30) {
        tokenStr = generateRandom4DigitToken();
        guard++;
      }

      const targetEmp = users.find(u => u.id === tokEmployeeId) || null;
      await addDoc(collection(db, "kasbon_tokens"), {
        token: tokenStr,
        status: "active",
        employeeId: targetEmp ? targetEmp.id : null,
        employeeName: targetEmp ? targetEmp.name : "Semua Karyawan",
        maxAmount: tokMaxAmount ? Number(tokMaxAmount) : null,
        note: tokNote.trim(),
        createdById: currentUser.id,
        createdByName: currentUser.name,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp()
      });

      await writeAuditLog({
        user: currentUser,
        action: "GENERATE_KASBON_TOKEN",
        target: `Token #${tokenStr}`,
        reason: targetEmp ? `Untuk ${targetEmp.name}` : "Untuk semua karyawan"
      });
      setTokMaxAmount("");
      setTokNote("");
      showToast(`Token Kasbon 4-Digit: ${tokenStr} siap diberikan ke kasir!`, "success");
    } catch (err) {
      showToast("Gagal membuat token kasbon: " + err.message, "error");
    } finally {
      setTokGenerating(false);
    }
  };

  // Catat Pelunasan / Potong Gaji Kasbon
  const handleRecordKasbonRepayment = async () => {
    if (!repayTargetKasbon) return;
    const payVal = Number(repayAmountInput) || 0;
    const currentRem = Number(repayTargetKasbon.remainingAmount ?? repayTargetKasbon.amount ?? 0);
    if (payVal <= 0 || payVal > currentRem) {
      showToast(`Nominal pelunasan harus antara Rp 1 s/d ${formatRupiah(currentRem)}.`, "error");
      return;
    }
    try {
      const newPaid = Number(repayTargetKasbon.paidAmount || 0) + payVal;
      const newRem = Math.max(0, currentRem - payVal);
      const newStatus = newRem === 0 ? "paid" : "partial";
      await updateDoc(doc(db, "kasbons", repayTargetKasbon.id), {
        paidAmount: newPaid,
        remainingAmount: newRem,
        status: newStatus,
        lastRepaidAt: serverTimestamp(),
        lastRepaidBy: currentUser.name
      });
      await writeAuditLog({
        user: currentUser,
        action: "REPAY_KASBON",
        target: `${repayTargetKasbon.transactionCode} (${repayTargetKasbon.employeeName})`,
        reason: `Cicilan/Pelunasan ${formatRupiah(payVal)}, sisa ${formatRupiah(newRem)}`
      });
      setRepayTargetKasbon(null);
      setRepayAmountInput("");
      showToast("Pembayaran kasbon karyawan dicatat!", "success");
    } catch (err) {
      showToast("Gagal memperbarui kasbon: " + err.message, "error");
    }
  };

  const openMenuForm = (menu = null) => {
    setEditingMenu(menu);
    setMenuAuthPin("");
    if (menu) {
      setMenuForm({
        sortOrder: Number(menu.sortOrder ?? 1),
        code: menu.code,
        name: menu.name,
        category: menu.category,
        price: String(menu.price),
        hpp: String(menu.hpp || 0),
        active: menu.active !== false
      });
    } else {
      const nextOrder = sortedMenusList.length > 0
        ? Math.max(...sortedMenusList.map(m => Number(m.sortOrder || 0))) + 1
        : 1;
      setMenuForm({
        sortOrder: nextOrder,
        code: `MN-${String(menus.length + 1).padStart(2, "0")}`,
        name: "",
        category: categories[0] || "UMUM",
        price: "",
        hpp: "",
        active: true
      });
    }
    setMenuModalOpen(true);
  };

  const handleSaveMenu = async (e) => {
    e.preventDefault();
    if (menuAuthPin !== settings.managerAuthPin) {
      showToast("PIN otorisasi perubahan menu/harga salah!", "error");
      return;
    }
    try {
      const payload = {
        sortOrder: Number(menuForm.sortOrder) || 999,
        code: menuForm.code.trim().toUpperCase(),
        name: menuForm.name.trim(),
        category: menuForm.category,
        price: Number(menuForm.price),
        hpp: Number(menuForm.hpp) || 0,
        active: Boolean(menuForm.active),
        updatedAt: serverTimestamp()
      };

      if (editingMenu) {
        await updateDoc(doc(db, "menus", editingMenu.id), payload);
        await writeAuditLog({
          user: currentUser,
          action: "UPDATE_MENU",
          target: `${payload.code} - ${payload.name}`,
          reason: `No Urut: ${payload.sortOrder}, Harga: ${formatRupiah(payload.price)}`
        });
        showToast("Menu diperbarui (transaksi lama tetap mempertahankan snapshot harga lama).", "success");
      } else {
        await addDoc(collection(db, "menus"), { ...payload, soldOut: false, createdAt: serverTimestamp() });
        await writeAuditLog({
          user: currentUser,
          action: "CREATE_MENU",
          target: `${payload.code} - ${payload.name}`,
          reason: "Menu baru ditambahkan"
        });
        showToast("Menu baru berhasil ditambahkan!", "success");
      }
      setMenuModalOpen(false);
    } catch (err) {
      showToast("Gagal menyimpan menu: " + err.message, "error");
    }
  };

  const handleAddCategory = async () => {
    if (!newCategoryName.trim()) return;
    if (categories.includes(newCategoryName.trim())) {
      showToast("Kategori sudah ada.", "error");
      return;
    }
    try {
      await setDoc(doc(db, "config", "categories"), { list: [...categories, newCategoryName.trim()] });
      setNewCategoryName("");
      showToast("Kategori baru ditambahkan.", "success");
    } catch (err) {
      showToast("Gagal menambah kategori: " + err.message, "error");
    }
  };

  const handleApproveCorrection = async (req, approve) => {
    try {
      await updateDoc(doc(db, "correction_requests", req.id), {
        status: approve ? "approved" : "rejected",
        reviewedBy: currentUser.name,
        reviewedAt: serverTimestamp()
      });

      if (approve) {
        await updateDoc(doc(db, "orders", req.orderId), {
          payments: [{ method: req.proposedMethod, amount: req.proposedAmount, corrected: true }],
          grandTotal: req.proposedAmount,
          totalPaid: req.proposedAmount,
          correctedNote: `Dikoreksi oleh ${currentUser.name}: ${req.reason}`,
          correctedAt: serverTimestamp()
        });
      }

      await writeAuditLog({
        user: currentUser,
        action: approve ? "APPROVE_CORRECTION" : "REJECT_CORRECTION",
        target: req.transactionCode,
        reason: req.reason
      });
      showToast(approve ? "Koreksi disetujui & diperbarui." : "Pengajuan koreksi ditolak.", "success");
    } catch (err) {
      showToast("Gagal memproses koreksi: " + err.message, "error");
    }
  };

  const handleReassignOpenBill = async (order, newCashierId) => {
    const targetCashier = users.find(u => u.id === newCashierId);
    if (!targetCashier) return;
    try {
      await updateDoc(doc(db, "orders", order.id), {
        cashierId: targetCashier.id,
        cashierName: targetCashier.name
      });
      await writeAuditLog({
        user: currentUser,
        action: "REASSIGN_OPEN_BILL",
        target: order.transactionCode,
        reason: `Dialihkan dari ${order.cashierName} ke ${targetCashier.name}`
      });
      showToast(`Open Bill dialihkan ke ${targetCashier.name}`, "success");
    } catch (err) {
      showToast("Gagal mengalihkan Open Bill: " + err.message, "error");
    }
  };

  const handleSaveBusinessSettings = async () => {
    try {
      await setDoc(doc(db, "config", "settings"), bizForm, { merge: true });
      await writeAuditLog({
        user: currentUser,
        action: "UPDATE_SETTINGS",
        target: "Konfigurasi Bisnis",
        reason: "Perubahan pengaturan outlet oleh Manager"
      });
      showToast("Pengaturan bisnis berhasil disimpan & tersinkronisasi!", "success");
    } catch (err) {
      showToast("Gagal menyimpan pengaturan: " + err.message, "error");
    }
  };

  const handleChangeUserPin = async (e) => {
    e.preventDefault();
    const targetUsr = users.find(u => u.id === targetPinUserId);
    if (!targetUsr) return;
    if (targetUsr.pin !== oldPinConfirm) {
      showToast("Konfirmasi PIN/kata sandi lama tidak cocok!", "error");
      return;
    }
    if (newPinValue.length < 4) {
      showToast("PIN baru minimal 4 digit angka.", "error");
      return;
    }
    try {
      await updateDoc(doc(db, "users", targetUsr.id), { pin: newPinValue, locked: false, failedAttempts: 0 });
      await writeAuditLog({
        user: currentUser,
        action: "CHANGE_USER_PIN",
        target: targetUsr.name,
        reason: "Perubahan PIN dengan verifikasi kredensial lama"
      });
      setOldPinConfirm(""); setNewPinValue("");
      showToast(`PIN untuk ${targetUsr.name} berhasil diperbarui!`, "success");
    } catch (err) {
      showToast("Gagal mengubah PIN: " + err.message, "error");
    }
  };

  const handleUnlockKasir = async (usr) => {
    try {
      await updateDoc(doc(db, "users", usr.id), { locked: false, failedAttempts: 0 });
      await writeAuditLog({
        user: currentUser,
        action: "UNLOCK_ACCOUNT",
        target: usr.name,
        reason: "Pemulihan akun terkunci oleh Manager"
      });
      showToast(`Akun ${usr.name} berhasil dibuka kembali!`, "success");
    } catch (err) {
      showToast("Gagal membuka kunci akun: " + err.message, "error");
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUserName.trim() || newUserPin.length < 4) {
      showToast("Nama dan PIN minimal 4 digit wajib diisi.", "error");
      return;
    }
    try {
      await addDoc(collection(db, "users"), {
        name: newUserName.trim(),
        role: newUserRole,
        pin: newUserPin,
        active: true,
        failedAttempts: 0,
        locked: false
      });
      await writeAuditLog({
        user: currentUser,
        action: "CREATE_USER",
        target: `${newUserName.trim()} (${newUserRole})`,
        reason: "Penambahan akun staf baru"
      });
      setNewUserName(""); setNewUserPin("");
      showToast("Akun baru berhasil ditambahkan!", "success");
    } catch (err) {
      showToast("Gagal menambah akun: " + err.message, "error");
    }
  };

  // Simpan Perubahan Edit Nama / Jabatan / Status Akun
  const openEditUserModal = (usr) => {
    setEditingUserObj(usr);
    setEditUserForm({
      name: usr.name || "",
      role: usr.role || "kasir",
      active: usr.active !== false
    });
  };

  const handleSaveEditedUser = async (e) => {
    e.preventDefault();
    if (!editingUserObj) return;
    const trimmedName = editUserForm.name.trim();
    if (!trimmedName) {
      showToast("Nama pengguna tidak boleh kosong.", "error");
      return;
    }
    if (editingUserObj.id === currentUser.id && !editUserForm.active) {
      showToast("Anda tidak dapat menonaktifkan akun yang sedang dipakai login.", "error");
      return;
    }
    setEditUserSaving(true);
    try {
      await updateDoc(doc(db, "users", editingUserObj.id), {
        name: trimmedName,
        role: editUserForm.role,
        active: Boolean(editUserForm.active),
        updatedAt: serverTimestamp()
      });
      await writeAuditLog({
        user: currentUser,
        action: "EDIT_USER",
        target: `${editingUserObj.name} -> ${trimmedName}`,
        reason: `Perubahan profil akun (${editUserForm.role.toUpperCase()}, ${editUserForm.active ? "Aktif" : "Nonaktif"})`
      });
      setEditingUserObj(null);
      showToast(`Data akun ${trimmedName} berhasil diperbarui!`, "success");
    } catch (err) {
      showToast("Gagal memperbarui akun: " + err.message, "error");
    } finally {
      setEditUserSaving(false);
    }
  };

  // Reset Semua Data Operasional di Semua Log (Kasir, Manager, Kitchen)
  const handleResetAllOperationalData = async (e) => {
    e.preventDefault();
    if (resetPinInput !== settings.managerAuthPin) {
      showToast("PIN Otorisasi Manager tidak sesuai!", "error");
      return;
    }
    if (resetConfirmWord.trim().toUpperCase() !== "RESET") {
      showToast('Ketik kata "RESET" dengan benar untuk mengonfirmasi penghapusan.', "error");
      return;
    }

    setResetLoading(true);
    try {
      const targets = [
        { col: "orders", items: orders },
        { col: "purchases", items: purchases },
        { col: "shifts", items: shifts },
        { col: "kitchen_tickets", items: kitchenTickets },
        { col: "attendances", items: attendances },
        { col: "kasbon_tokens", items: kasbonTokens },
        { col: "kasbons", items: kasbons },
        { col: "correction_requests", items: correctionRequests },
        { col: "archived_orders", items: archivedOrders },
        { col: "audit_logs", items: auditLogs }
      ];

      let deletedCount = 0;
      for (const group of targets) {
        for (const item of group.items || []) {
          if (item?.id) {
            await deleteDoc(doc(db, group.col, item.id));
            deletedCount++;
          }
        }
      }

      // Reset counter nomor urut transaksi harian (jika ada) & tulis 1 jejak audit reset
      await setDoc(doc(db, "config", "counters"), { resetAt: serverTimestamp() }, { merge: true });
      await writeAuditLog({
        user: currentUser,
        action: "RESET_ALL_DATA",
        target: `${deletedCount} rekaman dihapus`,
        reason: "Reset penuh seluruh data operasional di semua log (Kasir, Manager, Kitchen)"
      });

      setResetModalOpen(false);
      setResetPinInput("");
      setResetConfirmWord("");
      if (onRefreshData) onRefreshData();
      showToast(`Berhasil! ${deletedCount} data operasional di semua log telah dibersihkan.`, "success");
    } catch (err) {
      showToast("Gagal mereset data: " + err.message, "error");
    } finally {
      setResetLoading(false);
    }
  };

  const handleRunTwoYearArchive = async () => {
    const twoYearsAgo = Date.now() - (730 * 24 * 60 * 60 * 1000);
    const oldOrders = orders.filter(o => {
      const t = o.createdAt?.toDate ? o.createdAt.toDate().getTime() : new Date(o.clientCreatedAt || Date.now()).getTime();
      return t < twoYearsAgo;
    });
    if (oldOrders.length === 0) {
      showToast("Tidak ada transaksi yang berusia lebih dari 2 tahun.", "info");
      return;
    }
    try {
      for (const ord of oldOrders) {
        await setDoc(doc(db, "archived_orders", ord.id), { ...ord, archivedAt: serverTimestamp() });
        await deleteDoc(doc(db, "orders", ord.id));
      }
      await writeAuditLog({
        user: currentUser,
        action: "ARCHIVE_2_YEAR_ORDERS",
        target: `${oldOrders.length} transaksi`,
        reason: "Pemindahan otomatis transaksi > 2 tahun ke koleksi arsip terpisah"
      });
      showToast(`${oldOrders.length} transaksi lama dipindahkan ke arsip terpisah.`, "success");
    } catch (err) {
      showToast("Proses arsip terhenti aman tanpa menghapus data: " + err.message, "error");
    }
  };

  const handleDownloadFullBackup = () => {
    const backupPayload = {
      exportedAt: new Date().toISOString(),
      exportedBy: currentUser.name,
      settings,
      users: users.map(({ pin, ...safeUser }) => safeUser),
      categories, tables, menus, shifts, orders, purchases, attendances, kasbons, archivedOrders, auditLogs
    };
    const blob = new Blob([JSON.stringify(backupPayload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `RajaRasa_FullBackup_${getLocalTodayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("File backup JSON lengkap berhasil diunduh!", "success");
  };

  const pendingCorrections = correctionRequests.filter(c => c.status === "pending");
  const lockedUsers = users.filter(u => u.locked);
  const activeTokensCount = kasbonTokens.filter(t => t.status === "active").length;

  const totalResettableRecords =
    orders.length + purchases.length + shifts.length + kitchenTickets.length +
    attendances.length + kasbonTokens.length + kasbons.length +
    correctionRequests.length + archivedOrders.length + auditLogs.length;

  const managerTabs = [
    { id: "dashboard", label: "Dashboard & Laporan", Icon: LayoutDashboard },
    { id: "pembelian", label: "Pembelian", Icon: ShoppingBag },
    { id: "history", label: "History Transaksi", Icon: History, badge: pendingCorrections.length },
    { id: "absensi", label: "Absensi Karyawan", Icon: UserCheck },
    { id: "kasbon", label: "Kasbon & Token", Icon: Wallet, badge: activeTokensCount },
    { id: "menu", label: "Kelola Menu (XLS)", Icon: UtensilsCrossed },
    { id: "bisnis", label: "Kelola Bisnis", Icon: Settings, badge: lockedUsers.length }
  ];

  const totalMethodSum = Object.values(dashboardStats.byMethod).reduce((a, b) => a + b, 0) || 1;
  const cashPct = Math.round((dashboardStats.byMethod.cash / totalMethodSum) * 100);
  const qrisPct = Math.round((dashboardStats.byMethod.qris / totalMethodSum) * 100);
  const tfPct = Math.round((dashboardStats.byMethod.transfer / totalMethodSum) * 100);

  return (
    <div className="min-h-screen flex flex-col dark:bg-slate-950">
      <SharedHeader
        currentUser={currentUser} roleTitle="Log Manager" activeShift={activeShift}
        darkMode={darkMode} setDarkMode={setDarkMode} isOnline={isOnline} hasPendingSync={hasPendingSync}
        onRefreshData={onRefreshData} onLockScreen={onLockScreen} onLogout={onLogout}
      />

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <aside className="w-full lg:w-64 glass-panel dark:bg-slate-900/75 dark:border-slate-800/80 border-b lg:border-b-0 lg:border-r p-2.5 lg:p-4 flex lg:flex-col gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {managerTabs.map(tab => {
            const IconComp = tab.Icon;
            const isActive = subTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setSubTab(tab.id)}
                className={`px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-between gap-2 transition whitespace-nowrap ${
                  isActive
                    ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-lg shadow-brand-600/20"
                    : "text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/70"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <IconComp className={`w-4 h-4 ${isActive ? "text-white" : "text-slate-400"}`} />
                  <span>{tab.label}</span>
                </span>
                {tab.badge > 0 && (
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                    isActive ? "bg-white text-brand-700" : "bg-rose-500 text-white"
                  }`}>
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        <main className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-6">
          {(subTab === "dashboard" || subTab === "history" || subTab === "absensi") && (
            <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Dari Tanggal</label>
                <input type="date" value={filterStartDate} onChange={(e) => setFilterStartDate(e.target.value)} className="px-3 py-1.5 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-semibold" />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Sampai Tanggal</label>
                <input type="date" value={filterEndDate} onChange={(e) => setFilterEndDate(e.target.value)} className="px-3 py-1.5 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-semibold" />
              </div>
              {subTab !== "absensi" && (
                <>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Jam Mulai</label>
                    <input type="time" value={filterStartHour} onChange={(e) => setFilterStartHour(e.target.value)} className="px-2.5 py-1.5 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Jam Selesai</label>
                    <input type="time" value={filterEndHour} onChange={(e) => setFilterEndHour(e.target.value)} className="px-2.5 py-1.5 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Kasir</label>
                    <select value={filterCashier} onChange={(e) => setFilterCashier(e.target.value)} className="px-3 py-1.5 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-semibold">
                      <option value="Semua">Semua Kasir</option>
                      {users.filter(u => u.role === "kasir").map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Metode</label>
                    <select value={filterMethod} onChange={(e) => setFilterMethod(e.target.value)} className="px-3 py-1.5 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-semibold">
                      <option value="Semua">Semua</option>
                      <option value="cash">Cash</option>
                      <option value="qris">QRIS</option>
                      <option value="transfer">Transfer</option>
                    </select>
                  </div>
                </>
              )}
              <button
                onClick={subTab === "absensi" ? exportAttendancesToXLS : exportTransactionsToXLS}
                className="ml-auto px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 text-white text-xs font-bold shadow flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor XLS (Hitam-Putih)</span>
              </button>
            </div>
          )}

          {subTab === "dashboard" && (
            <div className="space-y-6 animate-enter">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="p-5 rounded-2xl bg-gradient-to-br from-brand-600 to-indigo-700 text-white shadow-lg shadow-brand-600/20">
                  <p className="text-xs font-bold uppercase tracking-wider text-brand-100">Omzet Bersih Terealisasi</p>
                  <h3 className="text-2xl font-extrabold mt-1">{formatRupiah(dashboardStats.netRevenue)}</h3>
                  <p className="text-[11px] text-brand-200 mt-2">
                    {dashboardStats.realizedCount} transaksi lunas • Rata-rata {formatRupiah(dashboardStats.avgOrderValue)}
                  </p>
                </div>

                <div className="p-5 rounded-2xl glass-card dark:bg-slate-900/75 dark:border-slate-800">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Estimasi Profit & Margin Kotor</p>
                  <h3 className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
                    {formatRupiah(dashboardStats.grossProfit)}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-2">
                    Margin {dashboardStats.grossMarginPct}% • Est. HPP Manual: {formatRupiah(dashboardStats.totalEstimatedHpp)}
                  </p>
                </div>

                <div className="p-5 rounded-2xl glass-card dark:bg-slate-900/75 dark:border-slate-800">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Open Bill & Piutang Kasbon</p>
                  <h3 className="text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">
                    Bill: {formatRupiah(dashboardStats.unpaidOpenValue)}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-2">
                    {dashboardStats.unpaidOpenCount} bill aktif • Kasbon Berjalan: <strong>{formatRupiah(dashboardStats.activeKasbonBalance)}</strong>
                  </p>
                </div>

                <div className="p-5 rounded-2xl glass-card dark:bg-slate-900/75 dark:border-slate-800">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Pengeluaran & Void</p>
                  <h3 className="text-xl font-extrabold text-rose-600 dark:text-rose-400 mt-1">
                    Belanja: {formatRupiah(dashboardStats.totalExpenses)}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-2">
                    Cash: {formatRupiah(dashboardStats.cashExpenses)} • Bank: {formatRupiah(dashboardStats.bankExpenses)} • Void: {dashboardStats.voidCount}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
                  <h4 className="text-sm font-extrabold mb-4">Rincian Penerimaan per Metode</h4>
                  <div className="flex items-center gap-6 my-auto">
                    <div
                      className="w-32 h-32 rounded-full shrink-0 shadow-inner"
                      style={{
                        background: `conic-gradient(#2563eb 0% ${cashPct}%, #10b981 ${cashPct}% ${cashPct + qrisPct}%, #f59e0b ${cashPct + qrisPct}% 100%)`
                      }}
                    ></div>
                    <div className="space-y-2 text-xs flex-1">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2"><span className="w-3 h-3 rounded-sm bg-brand-600"></span>Cash</span>
                        <span className="font-bold">{formatRupiah(dashboardStats.byMethod.cash)} ({cashPct}%)</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2"><span className="w-3 h-3 rounded-sm bg-emerald-500"></span>QRIS</span>
                        <span className="font-bold">{formatRupiah(dashboardStats.byMethod.qris)} ({qrisPct}%)</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2"><span className="w-3 h-3 rounded-sm bg-amber-500"></span>Transfer</span>
                        <span className="font-bold">{formatRupiah(dashboardStats.byMethod.transfer)} ({tfPct}%)</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                  <h4 className="text-sm font-extrabold mb-4">Tren Penjualan per Jam (Peak Hours)</h4>
                  <div className="h-40 flex items-end gap-1 pt-4 overflow-x-auto">
                    {(() => {
                      const maxHourVal = Math.max(...dashboardStats.hourlySales, 1);
                      return dashboardStats.hourlySales.map((val, hr) => {
                        const heightPct = Math.round((val / maxHourVal) * 100);
                        return (
                          <div key={hr} className="flex-1 min-w-[18px] flex flex-col items-center gap-1 group">
                            <div className="w-full bg-slate-200/70 dark:bg-slate-800 rounded-t-md h-28 flex items-end overflow-hidden">
                              <div
                                title={`Jam ${String(hr).padStart(2, "0")}:00 — ${formatRupiah(val)}`}
                                style={{ height: `${heightPct}%` }}
                                className="w-full bg-gradient-to-t from-brand-600 to-indigo-500 transition-all rounded-t-md"
                              ></div>
                            </div>
                            <span className="text-[9px] font-mono text-slate-400">{String(hr).padStart(2, "0")}</span>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                  <h4 className="text-xs font-extrabold uppercase text-slate-400 mb-3">Okupansi Meja Real-Time</h4>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-xl bg-brand-500/10 dark:bg-brand-950">
                      <p className="text-lg font-extrabold text-brand-600">{dashboardStats.occupiedCount}</p>
                      <p className="text-[10px] font-bold text-slate-500">Terisi</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-500/10 dark:bg-emerald-950">
                      <p className="text-lg font-extrabold text-emerald-600">{dashboardStats.emptyTablesCount}</p>
                      <p className="text-[10px] font-bold text-slate-500">Kosong</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-500/10 dark:bg-amber-950">
                      <p className="text-lg font-extrabold text-amber-600">{dashboardStats.openBillCount}</p>
                      <p className="text-[10px] font-bold text-slate-500">Open Bill</p>
                    </div>
                  </div>
                </div>

                <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                  <h4 className="text-xs font-extrabold uppercase text-slate-400 mb-3">Kecepatan Layanan & Dapur</h4>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Rata-rata Order → Lunas:</span>
                      <span className="font-extrabold">{dashboardStats.avgServiceMinutes} menit</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Rata-rata Waktu KDS Dapur:</span>
                      <span className="font-extrabold text-brand-600">{dashboardStats.avgKdsMinutes} menit</span>
                    </div>
                  </div>
                </div>

                <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                  <h4 className="text-xs font-extrabold uppercase text-slate-400 mb-3">Kontrol Shift Terakhir</h4>
                  {shifts.slice(0, 2).map(sh => (
                    <div key={sh.id} className="text-xs mb-2 pb-2 border-b last:border-0 border-slate-200/70 dark:border-slate-800">
                      <div className="flex justify-between font-bold">
                        <span>{sh.businessDate} ({sh.openedByName})</span>
                        <span className={sh.status === "open" ? "text-emerald-600" : "text-slate-400"}>{sh.status.toUpperCase()}</span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Modal: {formatRupiah(sh.openingCash)} {sh.reconciliation ? `• Selisih Kas: ${formatRupiah(sh.reconciliation.diffCash)}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                  <h4 className="text-sm font-extrabold mb-3 text-emerald-600">Menu Terlaris (Top 5)</h4>
                  {dashboardStats.topMenus.length === 0 ? <p className="text-xs text-slate-400">Belum ada data penjualan.</p> : (
                    <div className="space-y-2 text-xs">
                      {dashboardStats.topMenus.map((m, i) => (
                        <div key={i} className="flex justify-between items-center p-2.5 rounded-xl bg-white/70 dark:bg-slate-800/60">
                          <span className="font-bold">{i + 1}. {m.name}</span>
                          <span><strong>{m.qty} porsi</strong> • {formatRupiah(m.revenue)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                  <h4 className="text-sm font-extrabold mb-3 text-amber-600">Menu Kurang Laris</h4>
                  {dashboardStats.bottomMenus.length === 0 ? <p className="text-xs text-slate-400">Belum ada data penjualan.</p> : (
                    <div className="space-y-2 text-xs">
                      {dashboardStats.bottomMenus.map((m, i) => (
                        <div key={i} className="flex justify-between items-center p-2.5 rounded-xl bg-white/70 dark:bg-slate-800/60">
                          <span className="font-bold">{m.name}</span>
                          <span><strong>{m.qty} porsi</strong> • {formatRupiah(m.revenue)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {subTab === "pembelian" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-enter">
              <div className="lg:col-span-5 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 h-fit">
                <h3 className="text-base font-extrabold">Catat Pembelian / Pengeluaran (TRXPL)</h3>
                <form onSubmit={handleManagerPurchase} className="mt-4 space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">Nama Barang / Pengeluaran</label>
                    <input type="text" required value={buyName} onChange={(e) => setBuyName(e.target.value)} placeholder="Contoh: Ayam Segar 20 Ekor / Gas Elpiji" className="w-full px-3.5 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">Kode Barang</label>
                      <input type="text" value={buyCode} onChange={(e) => setBuyCode(e.target.value)} placeholder="BHN-02" className="w-full px-3.5 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">Tanggal Bisnis</label>
                      <input type="date" value={buyDate} onChange={(e) => setBuyDate(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">Qty</label>
                      <input type="number" min="1" required value={buyQty} onChange={(e) => setBuyQty(e.target.value)} className="w-full px-3.5 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-bold" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">Harga Satuan (Rp)</label>
                      <input type="number" required min="1" value={buyPrice} onChange={(e) => setBuyPrice(e.target.value)} className="w-full px-3.5 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-sm font-mono font-bold" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">Sumber Dana Pembayaran</label>
                    <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-200/60 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setBuyPaymentMethod("cash")}
                        className={`py-2 rounded-lg text-xs font-bold transition ${buyPaymentMethod === "cash" ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow" : "text-slate-600 dark:text-slate-300"}`}
                      >
                        Tunai (Laci Kasir)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBuyPaymentMethod("transfer")}
                        className={`py-2 rounded-lg text-xs font-bold transition ${buyPaymentMethod === "transfer" ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow" : "text-slate-600 dark:text-slate-300"}`}
                      >
                        Transfer Bank
                      </button>
                    </div>
                  </div>
                  {buyPaymentMethod === "transfer" && (
                    <select value={buyBank} onChange={(e) => setBuyBank(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-semibold">
                      {(settings.banks || []).map((b, i) => <option key={i} value={b}>{b}</option>)}
                    </select>
                  )}
                  <input type="text" value={buySupplier} onChange={(e) => setBuySupplier(e.target.value)} placeholder="Nama Toko / Supplier (opsional)" className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />
                  <input type="text" value={buyNotes} onChange={(e) => setBuyNotes(e.target.value)} placeholder="Catatan tambahan (opsional)" className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />

                  <button type="submit" disabled={buyLoading} className="w-full py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white font-bold text-xs shadow">
                    {buyLoading ? "Menyimpan..." : `Simpan Pembelian (${formatRupiah((Math.max(1, Number(buyQty) || 1)) * (Number(buyPrice) || 0))})`}
                  </button>
                </form>
              </div>

              <div className="lg:col-span-7 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl overflow-x-auto">
                <div className="p-4 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
                  <span className="font-extrabold text-sm">Riwayat Pembelian & Pengeluaran (Kasir + Manager)</span>
                  <button
                    onClick={exportTransactionsToXLS}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>XLS Hitam-Putih</span>
                  </button>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase font-bold">
                    <tr>
                      <th className="p-3">Kode TRXPL</th>
                      <th className="p-3">Nama Barang</th>
                      <th className="p-3">Metode</th>
                      <th className="p-3">Tanggal</th>
                      <th className="p-3 text-right">Total</th>
                      <th className="p-3 text-right">Struk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {purchases.map(p => (
                      <tr key={p.id}>
                        <td className="p-3 font-mono font-bold text-brand-600">{p.transactionCode}</td>
                        <td className="p-3 font-semibold">{p.itemName} <span className="text-slate-400">({p.qty || 1}x)</span></td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            p.paymentMethod === "transfer"
                              ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                              : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          }`}>
                            {p.paymentMethod === "transfer" ? "Transfer" : "Cash Laci"}
                          </span>
                        </td>
                        <td className="p-3">{p.businessDate}</td>
                        <td className="p-3 text-right font-extrabold">{formatRupiah(p.totalAmount ?? p.price)}</td>
                        <td className="p-3 text-right">
                          <button
                            onClick={() => {
                              const rawText = buildUniversalReceiptText({
                                type: "purchase",
                                record: {
                                  ...p,
                                  unitPrice: p.unitPrice ?? p.price,
                                  totalAmount: p.totalAmount ?? p.price,
                                  createdByName: p.recordedByName
                                },
                                settings,
                                isReprint: true
                              });
                              setReprintPreview({ title: `Bukti Pembelian ${p.transactionCode}`, rawText });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg glass-btn dark:bg-slate-800 font-bold hover:text-brand-600"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Struk</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subTab === "history" && (
            <div className="space-y-5 animate-enter">
              {pendingCorrections.length > 0 && (
                <div className="bg-amber-500/10 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 space-y-3">
                  <h4 className="text-sm font-extrabold text-amber-800 dark:text-amber-300">
                    Pengajuan Koreksi Transaksi Menunggu Persetujuan ({pendingCorrections.length})
                  </h4>
                  {pendingCorrections.map(req => (
                    <div key={req.id} className="p-3 rounded-xl bg-white/90 dark:bg-slate-900 border border-amber-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-bold text-brand-600">{req.transactionCode} — Diajukan oleh {req.requestedByName}</p>
                        <p>Perubahan: <strong>{req.proposedMethod.toUpperCase()} ({formatRupiah(req.proposedAmount)})</strong> • Alasan: <em>"{req.reason}"</em></p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button onClick={() => handleApproveCorrection(req, true)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold">Setujui</button>
                        <button onClick={() => handleApproveCorrection(req, false)} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">Tolak</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase font-bold">
                    <tr>
                      <th className="p-3">Kode TRXPJ</th>
                      <th className="p-3">Tanggal</th>
                      <th className="p-3">Kasir Pengelola</th>
                      <th className="p-3">Meja / Tipe</th>
                      <th className="p-3">Total</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Alihkan Open Bill</th>
                      <th className="p-3 text-right">Struk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {filteredOrders.map(o => (
                      <tr key={o.id}>
                        <td className="p-3 font-mono font-bold text-brand-600">{o.transactionCode}</td>
                        <td className="p-3">{o.businessDate}</td>
                        <td className="p-3 font-semibold">{o.cashierName}</td>
                        <td className="p-3">{o.orderType === "dine_in" ? o.tableName : "Take Away"}</td>
                        <td className="p-3 font-extrabold">{formatRupiah(o.grandTotal)}</td>
                        <td className="p-3">
                          {o.orderStatus === "void" ? (
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-bold" title={o.voidReason}>VOID</span>
                          ) : o.paymentStatus === "paid" ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">LUNAS</span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-700 font-bold">OPEN BILL</span>
                          )}
                        </td>
                        <td className="p-3">
                          {o.paymentStatus === "unpaid" && o.orderStatus !== "void" ? (
                            <select
                              value={o.cashierId}
                              onChange={(e) => handleReassignOpenBill(o, e.target.value)}
                              className="px-2 py-1 rounded-lg glass-input dark:bg-slate-800 dark:border-slate-700 text-xs"
                            >
                              {users.filter(u => u.role === "kasir" && u.active).map(k => (
                                <option key={k.id} value={k.id}>{k.name}</option>
                              ))}
                            </select>
                          ) : "-"}
                        </td>
                        <td className="p-3 text-right">
                          <button
                            onClick={() => {
                              const rawText = buildUniversalReceiptText({
                                type: "sale",
                                record: {
                                  ...o,
                                  subtotal: o.subtotal,
                                  discountAmount: o.discountAmount,
                                  taxAmount: o.taxAmount,
                                  serviceAmount: o.serviceChargeAmount,
                                  total: o.grandTotal,
                                  cashReceived: o.totalPaid,
                                  paymentMethod: (o.payments || []).map(p => `${p.method.toUpperCase()} (${formatRupiah(p.amount)})`).join(", ") || "CASH"
                                },
                                settings,
                                isReprint: true
                              });
                              setReprintPreview({ title: `Reprint Struk ${o.transactionCode}`, rawText });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg glass-btn dark:bg-slate-800 font-bold hover:text-brand-600"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Struk</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subTab === "absensi" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-enter">
              <div className="lg:col-span-4 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 h-fit space-y-3.5">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-emerald-600" />
                  <h3 className="text-base font-extrabold">Input Absensi Manual</h3>
                </div>
                <p className="text-xs text-slate-500">Gunakan form ini jika karyawan lupa absen di kasir atau mencatat Izin/Sakit.</p>

                <form onSubmit={handleManualAttendanceSubmit} className="space-y-3 text-xs">
                  <div>
                    <label className="block font-bold mb-1">Nama Karyawan</label>
                    <select value={manAttUserId} onChange={(e) => setManAttUserId(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-bold">
                      {users.filter(u => u.active !== false).map(u => (
                        <option key={u.id} value={u.id}>{u.name} ({u.role.toUpperCase()})</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold mb-1">Tanggal</label>
                      <input type="date" required value={manAttDate} onChange={(e) => setManAttDate(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Jam</label>
                      <input type="time" required value={manAttTime} onChange={(e) => setManAttTime(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold mb-1">Jenis Log</label>
                      <select value={manAttType} onChange={(e) => setManAttType(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-bold">
                        <option value="check_in">Absen Masuk</option>
                        <option value="check_out">Absen Pulang</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Status</label>
                      <select value={manAttStatus} onChange={(e) => setManAttStatus(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-bold">
                        <option value="Hadir">Hadir</option>
                        <option value="Terlambat">Terlambat</option>
                        <option value="Izin">Izin</option>
                        <option value="Sakit">Sakit</option>
                        <option value="Alpha">Alpha</option>
                      </select>
                    </div>
                  </div>
                  <input type="text" value={manAttNotes} onChange={(e) => setManAttNotes(e.target.value)} placeholder="Keterangan tambahan..." className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800" />
                  <button type="submit" disabled={manAttLoading} className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold shadow">
                    {manAttLoading ? "Menyimpan..." : "Simpan Absensi Manual"}
                  </button>
                </form>
              </div>

              <div className="lg:col-span-8 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl overflow-x-auto">
                <div className="p-4 border-b border-slate-200/70 dark:border-slate-800 font-extrabold text-sm">
                  Rekap Absensi Seluruh Karyawan (Kasir + Kitchen + Manual Manager)
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase font-bold">
                    <tr>
                      <th className="p-3">Tanggal & Jam</th>
                      <th className="p-3">Karyawan</th>
                      <th className="p-3">Jenis</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Sumber</th>
                      <th className="p-3">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {attendances.filter(a => {
                      const d = a.businessDate || (a.clientCreatedAt ? a.clientCreatedAt.slice(0, 10) : "");
                      return (!filterStartDate || d >= filterStartDate) && (!filterEndDate || d <= filterEndDate);
                    }).map(a => (
                      <tr key={a.id}>
                        <td className="p-3 font-mono">{a.businessDate} • {a.manualTime || formatDateTime(a.createdAt || a.clientCreatedAt).split(", ")[1] || "-"}</td>
                        <td className="p-3 font-bold">{a.userName} <span className="text-[10px] uppercase text-slate-400">({a.userRole})</span></td>
                        <td className="p-3">{a.type === "check_in" ? "Masuk" : a.type === "check_out" ? "Pulang" : "-"}</td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 font-bold">{a.status || "Hadir"}</span>
                        </td>
                        <td className="p-3 text-slate-500">{a.source === "manager_manual" ? "Manual Manager" : "Log Kasir"}</td>
                        <td className="p-3 text-slate-500">{a.notes || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subTab === "kasbon" && (
            <div className="space-y-6 animate-enter">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-indigo-600" />
                    <h3 className="text-base font-extrabold">Buat Token Kasbon 4-Digit</h3>
                  </div>
                  <p className="text-xs text-slate-500">Token bersifat sekali pakai untuk mengotorisasi pencairan kasbon di Log Kasir.</p>

                  <form onSubmit={handleGenerateKasbonToken} className="space-y-3 text-xs">
                    <div>
                      <label className="block font-bold mb-1">Peruntukan Karyawan</label>
                      <select value={tokEmployeeId} onChange={(e) => setTokEmployeeId(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-bold">
                        <option value="">-- Bebas (Semua Karyawan Aktif) --</option>
                        {users.filter(u => u.active !== false).map(u => (
                          <option key={u.id} value={u.id}>{u.name} ({u.role.toUpperCase()})</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Batas Maksimal Nominal (Rp - Opsional)</label>
                      <input type="number" min="0" value={tokMaxAmount} onChange={(e) => setTokMaxAmount(e.target.value)} placeholder="Kosongkan jika tanpa batas" className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono" />
                    </div>
                    <input type="text" value={tokNote} onChange={(e) => setTokNote(e.target.value)} placeholder="Catatan otorisasi..." className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800" />
                    <button type="submit" disabled={tokGenerating} className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-brand-600 text-white font-bold shadow">
                      {tokGenerating ? "Membuat Token..." : "Generate Token 4-Digit Random"}
                    </button>
                  </form>
                </div>

                <div className="lg:col-span-7 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                  <h3 className="text-base font-extrabold mb-3">Daftar Token Otorisasi Kasbon</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-72 overflow-y-auto pr-1">
                    {kasbonTokens.slice(0, 12).map(t => (
                      <div key={t.id} className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                        t.status === "active"
                          ? "bg-indigo-500/10 border-indigo-300/70 dark:border-indigo-800"
                          : "bg-slate-100/60 dark:bg-slate-800/50 border-slate-200/70 opacity-65"
                      }`}>
                        <div>
                          <p className="text-2xl font-mono font-extrabold tracking-widest text-indigo-700 dark:text-indigo-300">{t.token}</p>
                          <p className="text-xs font-bold mt-0.5">{t.employeeName}</p>
                          <p className="text-[11px] text-slate-500">
                            {t.maxAmount ? `Maks: ${formatRupiah(t.maxAmount)}` : "Tanpa batas nominal"}
                          </p>
                        </div>
                        <div className="text-right space-y-1.5">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            t.status === "active" ? "bg-emerald-500 text-white" : "bg-slate-400 text-white"
                          }`}>
                            {t.status === "active" ? "AKTIF" : t.status === "used" ? "TERPAKAI" : "BATAL"}
                          </span>
                          {t.status === "active" && (
                            <button
                              onClick={async () => {
                                await updateDoc(doc(db, "kasbon_tokens", t.id), { status: "revoked" });
                                showToast(`Token #${t.token} dibatalkan.`, "info");
                              }}
                              className="block ml-auto text-[11px] text-rose-600 font-bold hover:underline"
                            >
                              Cabut Token
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl overflow-x-auto">
                <div className="p-4 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
                  <span className="font-extrabold text-sm">Daftar Kasbon Karyawan & Status Pelunasan</span>
                  <button onClick={exportKasbonsToXLS} className="px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor Kasbon XLS (Hitam-Putih)</span>
                  </button>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase font-bold">
                    <tr>
                      <th className="p-3">Kode</th>
                      <th className="p-3">Tanggal</th>
                      <th className="p-3">Karyawan</th>
                      <th className="p-3">Sumber Dana</th>
                      <th className="p-3">Total Kasbon</th>
                      <th className="p-3">Sisa Tagihan</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {kasbons.map(k => {
                      const rem = Number(k.remainingAmount ?? k.amount ?? 0);
                      return (
                        <tr key={k.id}>
                          <td className="p-3 font-mono font-bold text-indigo-600">{k.transactionCode}</td>
                          <td className="p-3">{k.businessDate}</td>
                          <td className="p-3 font-bold">{k.employeeName}</td>
                          <td className="p-3">{k.source === "transfer" ? `Transfer (${k.bankAccount || "Bank"})` : "Cash Laci Kasir"}</td>
                          <td className="p-3 font-bold">{formatRupiah(k.amount)}</td>
                          <td className="p-3 font-extrabold text-rose-600">{formatRupiah(rem)}</td>
                          <td className="p-3">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              k.status === "paid" ? "bg-emerald-500/15 text-emerald-700" : "bg-amber-500/15 text-amber-700"
                            }`}>
                              {k.status === "paid" ? "LUNAS" : k.status === "partial" ? "CICIL" : "BELUM LUNAS"}
                            </span>
                          </td>
                          <td className="p-3 text-right">
                            {k.status !== "paid" && (
                              <button
                                onClick={() => { setRepayTargetKasbon(k); setRepayAmountInput(String(rem)); }}
                                className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                              >
                                Catat Pelunasan
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subTab === "menu" && (
            <div className="space-y-4 animate-enter">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold">Kelola Menu & Urutan Grid Kasir (Master Menu XLS)</h2>
                  <p className="text-xs text-slate-500">
                    Format Excel 5 kolom: <strong>No Urut | Kode Menu | Nama Menu | Kamar/Kategori | Harga (Rp)</strong>. Nomor urut menentukan posisi grid di layar kasir.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={menuFileInputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={handleImportMenu5ColXLS}
                    className="hidden"
                  />
                  <button
                    onClick={() => menuFileInputRef.current?.click()}
                    disabled={importingMenuXls}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{importingMenuXls ? "Mengimpor..." : "Impor Menu XLS (5 Kolom)"}</span>
                  </button>
                  <button onClick={handleExportMenu5ColXLS} className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor Menu XLS (5 Kolom)</span>
                  </button>
                  <button onClick={exportMenusToPDF} className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold">Ekspor PDF</button>
                  <button onClick={() => openMenuForm(null)} className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold shadow">+ Tambah Menu</button>
                </div>
              </div>

              <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 p-4 rounded-2xl flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-500">Kategori Aktif:</span>
                {categories.map(c => (
                  <span key={c} className="px-2.5 py-1 rounded-lg bg-brand-500/10 text-brand-700 dark:text-brand-300 text-xs font-bold">{c}</span>
                ))}
                <div className="flex gap-1.5 ml-auto">
                  <input
                    type="text"
                    placeholder="Kategori baru..."
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    className="px-3 py-1.5 rounded-xl glass-input dark:bg-slate-800 text-xs"
                  />
                  <button onClick={handleAddCategory} className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold">+ Tambah</button>
                </div>
              </div>

              <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase font-bold">
                    <tr>
                      <th className="p-3 w-20">No Urut</th>
                      <th className="p-3">Kode Menu</th>
                      <th className="p-3">Nama Menu</th>
                      <th className="p-3">Kamar/Kategori</th>
                      <th className="p-3">Harga (Rp)</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {sortedMenusList.map((m, idx) => (
                      <tr key={m.id}>
                        <td className="p-3 font-mono font-extrabold text-indigo-600">#{m.sortOrder ?? idx + 1}</td>
                        <td className="p-3 font-mono font-bold">{m.code}</td>
                        <td className="p-3 font-bold">{m.name}</td>
                        <td className="p-3">{m.category}</td>
                        <td className="p-3 font-extrabold text-brand-600">{formatRupiah(m.price)}</td>
                        <td className="p-3">
                          {m.active === false ? (
                            <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-600 font-bold">Nonaktif</span>
                          ) : m.soldOut ? (
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">Sold Out</span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">Tersedia</span>
                          )}
                        </td>
                        <td className="p-3 text-right">
                          <button onClick={() => openMenuForm(m)} className="px-3 py-1 rounded-lg bg-brand-500/15 text-brand-700 dark:text-brand-300 font-bold">
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subTab === "bisnis" && (
            <div className="space-y-5 animate-enter">
              <div className="flex flex-wrap gap-2">
                {[
                  { id: "usaha", label: "Identitas Usaha & Struk" },
                  { id: "keuangan", label: "Pembayaran, Pajak & Void" },
                  { id: "meja", label: "Daftar Meja" },
                  { id: "akun", label: "Akun, PIN & Buka Kunci" },
                  { id: "arsip_audit", label: "Arsip 2 Tahun, Backup & Audit" }
                ].map(t => (
                  <button
                    key={t.id}
                    onClick={() => setBizTab(t.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
                      bizTab === t.id ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow" : "glass-btn dark:bg-slate-900"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {bizTab === "usaha" && (
                <div className="max-w-2xl glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                  <h3 className="font-extrabold text-base">Identitas Outlet & Format Struk</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold mb-1">Nama Usaha</label>
                      <input type="text" value={bizForm.businessName || ""} onChange={(e) => setBizForm({ ...bizForm, businessName: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 text-xs" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Kode Outlet (2 Digit)</label>
                      <input type="text" maxLength={2} value={bizForm.outletCode || "01"} onChange={(e) => setBizForm({ ...bizForm, outletCode: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 text-xs font-mono font-bold" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Alamat Outlet</label>
                    <input type="text" value={bizForm.address || ""} onChange={(e) => setBizForm({ ...bizForm, address: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Nomor Telepon</label>
                    <input type="text" value={bizForm.phone || ""} onChange={(e) => setBizForm({ ...bizForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Ucapan Bawah Struk</label>
                    <textarea rows="2" value={bizForm.receiptFooter || ""} onChange={(e) => setBizForm({ ...bizForm, receiptFooter: e.target.value })} className="w-full p-3 rounded-xl glass-input dark:bg-slate-800 text-xs" />
                  </div>
                  <button onClick={handleSaveBusinessSettings} className="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-bold shadow">Simpan Pengaturan</button>
                </div>
              )}

              {bizTab === "keuangan" && (
                <div className="max-w-2xl glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 space-y-4 text-xs">
                  <h3 className="font-extrabold text-base">Metode Pembayaran, Pajak, Void & Otorisasi</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {["cash", "qris", "transfer", "card"].map(m => (
                      <label key={m} className="flex items-center gap-2 p-2.5 rounded-xl bg-white/70 dark:bg-slate-800 font-bold uppercase">
                        <input
                          type="checkbox"
                          checked={Boolean(bizForm.paymentMethods?.[m])}
                          onChange={(e) => setBizForm({
                            ...bizForm,
                            paymentMethods: { ...bizForm.paymentMethods, [m]: e.target.checked }
                          })}
                        />
                        <span>{m}</span>
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold mb-1">Service Charge (%)</label>
                      <input type="number" value={bizForm.serviceChargePercent ?? 0} onChange={(e) => setBizForm({ ...bizForm, serviceChargePercent: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800" />
                    </div>
                    <div>
                      <label className="flex items-center gap-1.5 font-bold mb-1">
                        <input type="checkbox" checked={Boolean(bizForm.taxEnabled)} onChange={(e) => setBizForm({ ...bizForm, taxEnabled: e.target.checked })} />
                        <span>Aktifkan Pajak (%)</span>
                      </label>
                      <input type="number" disabled={!bizForm.taxEnabled} value={bizForm.taxPercent ?? 11} onChange={(e) => setBizForm({ ...bizForm, taxPercent: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 disabled:opacity-40" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Batas Nominal Void Kasir (Rp)</label>
                      <input type="number" value={bizForm.voidApprovalLimit ?? 100000} onChange={(e) => setBizForm({ ...bizForm, voidApprovalLimit: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold mb-1">PIN Otorisasi Ubah Menu/Void/Reset</label>
                      <input type="password" maxLength={6} value={bizForm.managerAuthPin || ""} onChange={(e) => setBizForm({ ...bizForm, managerAuthPin: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono" />
                    </div>
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white/70 dark:bg-slate-800 font-bold w-full">
                        <input type="checkbox" checked={bizForm.kitchenSoundEnabled !== false} onChange={(e) => setBizForm({ ...bizForm, kitchenSoundEnabled: e.target.checked })} />
                        <span>Suara Notifikasi Kitchen Aktif</span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold mb-1">Daftar Rekening Bank Transfer Indonesia</label>
                    <div className="space-y-1.5 mb-2">
                      {(bizForm.banks || []).map((b, i) => (
                        <div key={i} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-white/70 dark:bg-slate-800">
                          <span>{b}</span>
                          <button onClick={() => setBizForm({ ...bizForm, banks: bizForm.banks.filter((_, idx) => idx !== i) })} className="text-rose-500 font-bold">Hapus</button>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input type="text" placeholder="Contoh: BSI - 77889900 (PT Raja Rasa)" value={newBankInput} onChange={(e) => setNewBankInput(e.target.value)} className="flex-1 px-3 py-1.5 rounded-xl glass-input dark:bg-slate-800" />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newBankInput.trim()) return;
                          setBizForm({ ...bizForm, banks: [...(bizForm.banks || []), newBankInput.trim()] });
                          setNewBankInput("");
                        }}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 text-white font-bold"
                      >
                        + Bank
                      </button>
                    </div>
                  </div>

                  <button onClick={handleSaveBusinessSettings} className="px-5 py-2.5 rounded-xl bg-brand-600 text-white font-bold shadow">Simpan Konfigurasi Keuangan</button>
                </div>
              )}

              {bizTab === "meja" && (
                <div className="max-w-xl glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 space-y-4 text-xs">
                  <h3 className="font-extrabold text-base">Daftar Meja Dine In</h3>
                  <div className="flex gap-2">
                    <input type="text" placeholder="Nama Meja (misal: Meja 07)" value={newTableName} onChange={(e) => setNewTableName(e.target.value)} className="flex-1 px-3 py-2 rounded-xl glass-input dark:bg-slate-800" />
                    <select value={newTableArea} onChange={(e) => setNewTableArea(e.target.value)} className="px-3 py-2 rounded-xl glass-input dark:bg-slate-800">
                      <option>Indoor</option>
                      <option>Outdoor</option>
                      <option>VIP</option>
                    </select>
                    <button
                      onClick={async () => {
                        if (!newTableName.trim()) return;
                        const updated = [...tables, { id: `T${Date.now()}`, name: newTableName.trim(), area: newTableArea }];
                        await setDoc(doc(db, "config", "tables"), { list: updated });
                        setNewTableName("");
                        showToast("Meja ditambahkan.", "success");
                      }}
                      className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold"
                    >
                      + Meja
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {tables.map(t => (
                      <div key={t.id} className="p-3 rounded-xl bg-white/70 dark:bg-slate-800 flex items-center justify-between">
                        <div>
                          <p className="font-bold">{t.name}</p>
                          <p className="text-[10px] text-slate-400">{t.area}</p>
                        </div>
                        <button
                          onClick={async () => {
                            await setDoc(doc(db, "config", "tables"), { list: tables.filter(x => x.id !== t.id) });
                          }}
                          className="text-rose-500 font-bold"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {bizTab === "akun" && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
                  <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                    <h3 className="font-extrabold text-base">Daftar Akun, Edit Nama & Buka Kunci (5x Salah PIN)</h3>
                    <div className="space-y-2">
                      {users.map(u => (
                        <div key={u.id} className="p-3 rounded-xl bg-white/70 dark:bg-slate-800 flex items-center justify-between gap-2">
                          <div>
                            <p className="font-bold flex items-center flex-wrap gap-1.5">
                              <span>{u.name}</span>
                              <span className="uppercase text-[10px] px-2 py-0.5 rounded bg-brand-500/15 text-brand-700 dark:text-brand-300">
                                {u.role}
                              </span>
                              {u.active === false && (
                                <span className="uppercase text-[10px] px-2 py-0.5 rounded bg-slate-200 text-slate-600">
                                  Nonaktif
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-400">{u.locked ? "Status: TERKUNCI" : u.active === false ? "Status: Nonaktif" : "Status: Aktif"}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditUserModal(u)}
                              className="px-2.5 py-1.5 rounded-lg glass-btn dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-brand-600 font-bold inline-flex items-center gap-1"
                              title="Edit Nama / Peran Akun"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            {u.locked && (
                              <button onClick={() => handleUnlockKasir(u)} className="px-3 py-1.5 rounded-lg bg-amber-500 text-white font-bold">
                                Buka Kunci
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <form onSubmit={handleCreateUser} className="pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-2.5">
                      <p className="font-bold">Tambah Akun Pengguna Baru</p>
                      <div className="grid grid-cols-3 gap-2">
                        <input type="text" placeholder="Nama" value={newUserName} onChange={(e) => setNewUserName(e.target.value)} className="px-3 py-2 rounded-xl glass-input dark:bg-slate-800" />
                        <select value={newUserRole} onChange={(e) => setNewUserRole(e.target.value)} className="px-3 py-2 rounded-xl glass-input dark:bg-slate-800">
                          <option value="kasir">Kasir</option>
                          <option value="manager">Manager</option>
                          <option value="kitchen">Kitchen</option>
                        </select>
                        <input type="password" maxLength={6} placeholder="PIN" value={newUserPin} onChange={(e) => setNewUserPin(e.target.value)} className="px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono" />
                      </div>
                      <button type="submit" className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold">+ Buat Akun</button>
                    </form>
                  </div>

                  <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 h-fit space-y-3">
                    <h3 className="font-extrabold text-base">Ubah PIN Akun (Wajib Konfirmasi PIN Lama)</h3>
                    <form onSubmit={handleChangeUserPin} className="space-y-3">
                      <div>
                        <label className="block font-bold mb-1">Pilih Akun</label>
                        <select value={targetPinUserId} onChange={(e) => setTargetPinUserId(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-bold">
                          {users.map(u => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block font-bold mb-1">PIN Lama Akun Tersebut</label>
                        <input type="password" maxLength={6} required value={oldPinConfirm} onChange={(e) => setOldPinConfirm(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono" />
                      </div>
                      <div>
                        <label className="block font-bold mb-1">PIN Baru (4-6 Digit)</label>
                        <input type="password" maxLength={6} required value={newPinValue} onChange={(e) => setNewPinValue(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono" />
                      </div>
                      <button type="submit" className="w-full py-2.5 rounded-xl bg-brand-600 text-white font-bold">Simpan PIN Baru</button>
                    </form>
                  </div>
                </div>
              )}

              {bizTab === "arsip_audit" && (
                <div className="space-y-5 text-xs">
                  <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="font-extrabold text-base">Arsip 2 Tahun & Backup Database</h3>
                      <p className="text-slate-500 mt-1">
                        Total Arsip Terpisah (&gt; 2 tahun): <strong>{archivedOrders.length} transaksi</strong>.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={handleRunTwoYearArchive} className="px-4 py-2.5 rounded-xl bg-amber-600 text-white font-bold">
                        Jalankan Arsip &gt; 2 Tahun
                      </button>
                      <button onClick={handleDownloadFullBackup} className="px-4 py-2.5 rounded-xl bg-brand-600 text-white font-bold shadow">
                        Unduh Backup JSON
                      </button>
                    </div>
                  </div>

                  {/* ZONA BERBAHAYA: RESET SEMUA DATA DI SEMUA LOG */}
                  <div className="rounded-2xl bg-rose-500/10 dark:bg-rose-950/40 border border-rose-300/80 dark:border-rose-800 p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="font-extrabold text-base text-rose-700 dark:text-rose-300 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4" />
                        <span>Reset Semua Data Operasional (Semua Log)</span>
                      </h3>
                      <p className="text-slate-600 dark:text-slate-300 mt-1 max-w-2xl">
                        Menghapus permanen seluruh riwayat penjualan, pembelian, shift kasir, tiket kitchen, absensi, kasbon, arsip, dan audit log (<strong>{totalResettableRecords} rekaman</strong>). Data akun staf, menu, kategori, dan meja tetap dipertahankan.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setResetPinInput("");
                        setResetConfirmWord("");
                        setResetModalOpen(true);
                      }}
                      className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-lg shadow-rose-600/25 inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Reset Semua Data</span>
                    </button>
                  </div>

                  <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl overflow-x-auto">
                    <div className="p-4 border-b border-slate-200/70 dark:border-slate-800 font-extrabold text-sm">
                      Audit Trail Sistem (Real-Time)
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase font-bold">
                        <tr>
                          <th className="p-3">Waktu</th>
                          <th className="p-3">Pengguna</th>
                          <th className="p-3">Tindakan</th>
                          <th className="p-3">Objek</th>
                          <th className="p-3">Alasan / Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                        {auditLogs.slice(0, 50).map(log => (
                          <tr key={log.id}>
                            <td className="p-3 whitespace-nowrap text-slate-400">{formatDateTime(log.createdAt || log.clientTime)}</td>
                            <td className="p-3 font-bold">{log.userName} ({log.userRole})</td>
                            <td className="p-3 font-mono font-bold text-brand-600">{log.action}</td>
                            <td className="p-3 font-semibold">{log.target}</td>
                            <td className="p-3 text-slate-500">{log.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODAL EDIT NAMA / PERAN AKUN PENGGUNA */}
          {editingUserObj && (
            <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-enter">
              <div className="glass-modal bg-white/95 dark:bg-slate-900/95 w-full max-w-sm rounded-3xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-extrabold">Edit Profil Akun Staf</h3>
                  <button onClick={() => setEditingUserObj(null)} className="w-8 h-8 rounded-full glass-btn dark:bg-slate-800 flex items-center justify-center">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleSaveEditedUser} className="space-y-3 text-xs">
                  <div>
                    <label className="block font-bold mb-1">Nama Kasir / Manager / Kitchen</label>
                    <input
                      type="text"
                      required
                      value={editUserForm.name}
                      onChange={(e) => setEditUserForm({ ...editUserForm, name: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl glass-input dark:bg-slate-800 font-bold text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Peran / Area Log</label>
                    <select
                      value={editUserForm.role}
                      onChange={(e) => setEditUserForm({ ...editUserForm, role: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-xl glass-input dark:bg-slate-800 font-bold"
                    >
                      <option value="kasir">Kasir</option>
                      <option value="manager">Manager</option>
                      <option value="kitchen">Kitchen</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2 font-bold pt-1">
                    <input
                      type="checkbox"
                      checked={editUserForm.active}
                      onChange={(e) => setEditUserForm({ ...editUserForm, active: e.target.checked })}
                    />
                    <span>Akun Aktif (Dapat Login)</span>
                  </label>
                  <div className="flex gap-2 pt-2">
                    <button type="button" onClick={() => setEditingUserObj(null)} className="flex-1 py-2.5 rounded-xl glass-btn dark:bg-slate-800 font-bold">
                      Batal
                    </button>
                    <button type="submit" disabled={editUserSaving} className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 text-white font-bold shadow">
                      {editUserSaving ? "Menyimpan..." : "Simpan Perubahan"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* MODAL KONFIRMASI RESET SEMUA DATA OPERASIONAL */}
          {resetModalOpen && (
            <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4 animate-enter">
              <div className="glass-modal bg-white/95 dark:bg-slate-900/95 w-full max-w-md rounded-3xl border border-rose-300 dark:border-rose-800 p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-extrabold text-rose-600 flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5" />
                    <span>Konfirmasi Reset Semua Data</span>
                  </h3>
                  <button onClick={() => setResetModalOpen(false)} className="w-8 h-8 rounded-full glass-btn dark:bg-slate-800 flex items-center justify-center">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 space-y-1">
                  <p className="font-bold">Tindakan ini tidak dapat dibatalkan!</p>
                  <p>Seluruh data di Log Kasir, Log Manager, dan Log Kitchen ({totalResettableRecords} rekaman) akan dihapus permanen. Disarankan mengunduh Backup JSON terlebih dahulu.</p>
                </div>

                <form onSubmit={handleResetAllOperationalData} className="space-y-3 text-xs">
                  <div>
                    <label className="block font-bold mb-1">PIN Otorisasi Manager</label>
                    <input
                      type="password"
                      maxLength={6}
                      required
                      value={resetPinInput}
                      onChange={(e) => setResetPinInput(e.target.value)}
                      placeholder="••••"
                      className="w-full px-3.5 py-2.5 rounded-xl glass-input dark:bg-slate-800 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">
                      Ketik <span className="font-mono text-rose-600">RESET</span> untuk mengonfirmasi
                    </label>
                    <input
                      type="text"
                      required
                      value={resetConfirmWord}
                      onChange={(e) => setResetConfirmWord(e.target.value)}
                      placeholder="RESET"
                      className="w-full px-3.5 py-2.5 rounded-xl glass-input dark:bg-slate-800 font-mono font-bold uppercase"
                    />
                  </div>
                  <div className="flex gap-2 pt-2">
                    <button type="button" onClick={() => setResetModalOpen(false)} className="flex-1 py-2.5 rounded-xl glass-btn dark:bg-slate-800 font-bold">
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={resetLoading || resetConfirmWord.trim().toUpperCase() !== "RESET"}
                      className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white font-bold shadow"
                    >
                      {resetLoading ? "Menghapus Data..." : "Hapus Semua Data"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* MODAL EDIT / TAMBAH MENU */}
          {menuModalOpen && (
            <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-enter">
              <div className="glass-modal bg-white/95 dark:bg-slate-900/95 w-full max-w-md rounded-3xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-extrabold">{editingMenu ? "Edit Menu" : "Tambah Menu Baru"}</h3>
                  <button onClick={() => setMenuModalOpen(false)} className="w-8 h-8 rounded-full glass-btn dark:bg-slate-800 flex items-center justify-center">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleSaveMenu} className="space-y-3 text-xs">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block font-bold mb-1">No Urut Grid</label>
                      <input type="number" min="1" required value={menuForm.sortOrder} onChange={(e) => setMenuForm({ ...menuForm, sortOrder: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono font-bold" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Kode Menu</label>
                      <input type="text" required value={menuForm.code} onChange={(e) => setMenuForm({ ...menuForm, code: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono uppercase" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Kategori</label>
                      <select value={menuForm.category} onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-bold">
                        {categories.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Nama Menu</label>
                    <input type="text" required value={menuForm.name} onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800" />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold mb-1">Harga Jual (Rp)</label>
                      <input type="number" required min="0" value={menuForm.price} onChange={(e) => setMenuForm({ ...menuForm, price: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono font-bold" />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">Estimasi HPP Manual (Rp)</label>
                      <input type="number" min="0" value={menuForm.hpp} onChange={(e) => setMenuForm({ ...menuForm, hpp: e.target.value })} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 font-mono" />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 font-bold">
                    <input type="checkbox" checked={menuForm.active} onChange={(e) => setMenuForm({ ...menuForm, active: e.target.checked })} />
                    <span>Menu Aktif (Tampil di Kasir)</span>
                  </label>
                  <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800">
                    <label className="block font-bold text-amber-600 mb-1">PIN Otorisasi Manager (Wajib)</label>
                    <input type="password" required maxLength={6} value={menuAuthPin} onChange={(e) => setMenuAuthPin(e.target.value)} placeholder="••••" className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 border-amber-300 font-mono text-sm" />
                  </div>
                  <button type="submit" className="w-full py-3 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 text-white font-bold shadow">Simpan Perubahan Menu</button>
                </form>
              </div>
            </div>
          )}

          {/* MODAL PELUNASAN / CICILAN KASBON */}
          {repayTargetKasbon && (
            <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-enter">
              <div className="glass-modal bg-white/95 dark:bg-slate-900/95 w-full max-w-sm rounded-3xl p-6 space-y-4">
                <h3 className="text-base font-extrabold">Catat Pelunasan Kasbon</h3>
                <p className="text-xs text-slate-500">
                  Karyawan: <strong>{repayTargetKasbon.employeeName}</strong> ({repayTargetKasbon.transactionCode})
                </p>
                <div>
                  <label className="block text-xs font-bold mb-1">Nominal Bayar / Potong Gaji (Rp)</label>
                  <input
                    type="number"
                    min="1"
                    value={repayAmountInput}
                    onChange={(e) => setRepayAmountInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl glass-input dark:bg-slate-800 font-mono font-bold text-sm"
                  />
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setRepayTargetKasbon(null)} className="flex-1 py-2.5 rounded-xl glass-btn dark:bg-slate-800 text-xs font-bold">Batal</button>
                  <button onClick={handleRecordKasbonRepayment} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold">Simpan Pelunasan</button>
                </div>
              </div>
            </div>
          )}

          {/* MODAL REPRINT STRUK */}
          {reprintPreview && (
            <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-enter">
              <div className="glass-modal bg-white/95 dark:bg-slate-900/95 w-full max-w-sm rounded-3xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-extrabold">{reprintPreview.title}</h3>
                  <button onClick={() => setReprintPreview(null)} className="w-8 h-8 rounded-full glass-btn dark:bg-slate-800 flex items-center justify-center">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <pre id="thermal-print-area" className="p-4 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
                  {reprintPreview.rawText}
                </pre>
                <button
                  onClick={async () => {
                    if (printerEngine.btCharacteristic) {
                      try {
                        await printerEngine.printRawText(reprintPreview.rawText);
                        showToast("Struk berhasil dicetak ke Bluetooth!", "success");
                      } catch (e) {
                        window.print();
                      }
                    } else {
                      window.print();
                    }
                  }}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 text-white font-bold text-xs flex items-center justify-center gap-2 shadow"
                >
                  <Printer className="w-4 h-4" />
                  <span>Cetak Sekarang (Bluetooth / Sistem)</span>
                </button>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
