import React, { useState, useEffect, useMemo } from 'react';
import {
  UtensilsCrossed, ReceiptText, History, ShoppingBag, Calculator, Printer,
  LockKeyhole, Search, Plus, Minus, Trash2, CreditCard, Pin, Clock,
  ShoppingBasket, CheckCircle2, AlertTriangle, Bluetooth, X, QrCode,
  FileEdit, Ban, UserCheck, Wallet, KeyRound, LogIn, LogOut as LogOutIcon,
  ShieldCheck
} from 'lucide-react';
import { db, collection, doc, addDoc, updateDoc, serverTimestamp } from '../firebase';
import {
  SharedHeader, formatRupiah, getLocalTodayISO, formatDateTime,
  generateServerTransactionCode, writeAuditLog, printerEngine,
  sortMenusByOrder, buildUniversalReceiptText
} from '../helpers';

export default function CashierLog({
  currentUser, users, settings, menus, categories, tables,
  orders, purchases, activeShift,
  attendances = [], kasbonTokens = [], kasbons = [],
  darkMode, setDarkMode,
  isOnline, hasPendingSync, onRefreshData, onLockScreen, onLogout, showToast
}) {
  const [subTab, setSubTab] = useState("menu");

  // Open Shift
  const [shiftSchedule, setShiftSchedule] = useState("Pagi (08:00 - 16:00)");
  const [openingCash, setOpeningCash] = useState("300000");
  const [businessDate, setBusinessDate] = useState(getLocalTodayISO());
  const [shiftLoading, setShiftLoading] = useState(false);

  // Close Shift & Rekonsiliasi
  const [showCloseShiftModal, setShowCloseShiftModal] = useState(false);
  const [physicalCashInput, setPhysicalCashInput] = useState("");
  const [closeShiftNotes, setCloseShiftNotes] = useState("");

  // Cart & Pesanan
  const [selectedCategory, setSelectedCategory] = useState("Semua");
  const [searchMenu, setSearchMenu] = useState("");
  const [cart, setCart] = useState([]);
  const [orderType, setOrderType] = useState("dine_in");
  const [selectedTableId, setSelectedTableId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [generalNote, setGeneralNote] = useState("");
  const [discountPercent, setDiscountPercent] = useState(settings.defaultDiscountPercent || 0);
  const [activeOpenBillId, setActiveOpenBillId] = useState(null);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);

  // Pembayaran & Split Payment
  const [showPayModal, setShowPayModal] = useState(false);
  const [targetPayOrder, setTargetPayOrder] = useState(null);
  const [paymentsList, setPaymentsList] = useState([{ method: "cash", amount: "", bank: settings.banks?.[0] || "", qrisConfirmed: false }]);
  const [isProcessingPay, setIsProcessingPay] = useState(false);

  // History, Void & Koreksi
  const [historySearch, setHistorySearch] = useState("");
  const [voidTargetOrder, setVoidTargetOrder] = useState(null);
  const [voidReason, setVoidReason] = useState("");
  const [managerOverridePin, setManagerOverridePin] = useState("");
  const [correctionTargetOrder, setCorrectionTargetOrder] = useState(null);
  const [correctionNewMethod, setCorrectionNewMethod] = useState("cash");
  const [correctionNewAmount, setCorrectionNewAmount] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");

  // Pembelian Barang (Cash Laci vs Transfer Bank)
  const [buyName, setBuyName] = useState("");
  const [buyCode, setBuyCode] = useState("");
  const [buyQty, setBuyQty] = useState("1");
  const [buyPrice, setBuyPrice] = useState("");
  const [buySupplier, setBuySupplier] = useState("");
  const [buyPaymentMethod, setBuyPaymentMethod] = useState("cash");
  const [buyBank, setBuyBank] = useState(settings.banks?.[0] || "");
  const [buyNotes, setBuyNotes] = useState("");
  const [buySubmitting, setBuySubmitting] = useState(false);

  // Absensi Kasir
  const [attStaffId, setAttStaffId] = useState(currentUser?.id || "");
  const [attNotes, setAttNotes] = useState("");
  const [attLoading, setAttLoading] = useState(false);

  // Kasbon (Terkunci otomatis ke akun currentUser yang login dengan PIN)
  const [kbAmount, setKbAmount] = useState("");
  const [kbSource, setKbSource] = useState("cash");
  const [kbBank, setKbBank] = useState(settings.banks?.[0] || "");
  const [kbTokenInput, setKbTokenInput] = useState("");
  const [kbNotes, setKbNotes] = useState("");
  const [kbLoading, setKbLoading] = useState(false);

  // Kalkulator Digital
  const [calcDisplay, setCalcDisplay] = useState("0");
  const [calcPrev, setCalcPrev] = useState(null);
  const [calcOp, setCalcOp] = useState(null);
  const [calcResetNext, setCalcResetNext] = useState(false);

  // Cetak Struk Universal (Penjualan & Pembelian)
  const [btConnectedName, setBtConnectedName] = useState(printerEngine.btDevice?.name || "");
  const [printerMode, setPrinterMode] = useState("browser");
  const [lanPrinterIp, setLanPrinterIp] = useState("192.168.1.100");
  const [lastReceiptPayload, setLastReceiptPayload] = useState(null);
  const [printStatusMsg, setPrintStatusMsg] = useState("");

  useEffect(() => {
    setDiscountPercent(settings.defaultDiscountPercent || 0);
  }, [settings.defaultDiscountPercent]);

  useEffect(() => {
    if (settings.banks?.length > 0) {
      if (!buyBank) setBuyBank(settings.banks[0]);
      if (!kbBank) setKbBank(settings.banks[0]);
    }
  }, [settings.banks]);

  const currentOpenShift = activeShift;

  const formatReceiptForPrinter = (payload) => {
    if (!payload?.record) return "";
    const rec = payload.record;
    if (payload.type === "purchase") {
      return buildUniversalReceiptText({
        type: "purchase",
        record: {
          ...rec,
          unitPrice: rec.unitPrice ?? rec.price,
          totalAmount: rec.totalAmount ?? rec.price,
          createdByName: rec.recordedByName
        },
        settings,
        isReprint: Boolean(payload.isReprint)
      });
    }
    return buildUniversalReceiptText({
      type: "sale",
      record: {
        ...rec,
        subtotal: rec.subtotal,
        discountAmount: rec.discountAmount,
        taxAmount: rec.taxAmount,
        serviceAmount: rec.serviceChargeAmount,
        total: rec.grandTotal,
        cashReceived: rec.totalPaid,
        paymentMethod: (rec.payments || []).map(p => `${p.method.toUpperCase()} (${formatRupiah(p.amount)})`).join(", ") || "CASH"
      },
      settings,
      isReprint: Boolean(payload.isReprint)
    });
  };

  const handleOpenShift = async (e) => {
    e.preventDefault();
    if (currentOpenShift) {
      showToast("Shift operasional masih aktif. Tutup shift sebelumnya terlebih dahulu.", "error");
      return;
    }
    setShiftLoading(true);
    try {
      await addDoc(collection(db, "shifts"), {
        outletCode: settings.outletCode || "01",
        openedById: currentUser.id,
        openedByName: currentUser.name,
        schedule: shiftSchedule,
        openingCash: Number(openingCash) || 0,
        businessDate,
        status: "open",
        openedAt: serverTimestamp(),
        activeCashiers: [{ id: currentUser.id, name: currentUser.name, joinedAt: new Date().toISOString() }]
      });
      await writeAuditLog({
        user: currentUser,
        action: "OPEN_SHIFT",
        target: `Shift ${businessDate}`,
        reason: `Modal awal ${formatRupiah(openingCash)}`
      });
      showToast("Shift berhasil dibuka!", "success");
    } catch (err) {
      showToast("Gagal membuka shift: " + err.message, "error");
    } finally {
      setShiftLoading(false);
    }
  };

  // Rekonsiliasi Shift: Memperhitungkan Omzet Tunai - Pembelian Tunai Laci - Kasbon Tunai Laci
  const shiftReconciliation = useMemo(() => {
    if (!currentOpenShift) return null;
    const shiftOrders = orders.filter(
      o => o.shiftId === currentOpenShift.id && o.paymentStatus === "paid" && o.orderStatus !== "void"
    );
    let cashTotal = 0, qrisTotal = 0, transferTotal = 0, cardTotal = 0, grandTotal = 0;
    shiftOrders.forEach(o => {
      grandTotal += (o.grandTotal || 0);
      (o.payments || []).forEach(p => {
        if (p.method === "cash") cashTotal += Number(p.amount || 0);
        else if (p.method === "qris") qrisTotal += Number(p.amount || 0);
        else if (p.method === "transfer") transferTotal += Number(p.amount || 0);
        else if (p.method === "card") cardTotal += Number(p.amount || 0);
      });
      if (o.changeAmount > 0) cashTotal -= Number(o.changeAmount);
    });

    const shiftPurchases = purchases.filter(
      p => p.shiftId === currentOpenShift.id || p.businessDate === currentOpenShift.businessDate
    );
    const cashPurchaseOut = shiftPurchases
      .filter(p => (p.paymentMethod || "cash") === "cash")
      .reduce((sum, p) => sum + Number(p.totalAmount ?? p.price ?? 0), 0);
    const transferPurchaseOut = shiftPurchases
      .filter(p => p.paymentMethod === "transfer")
      .reduce((sum, p) => sum + Number(p.totalAmount ?? p.price ?? 0), 0);

    const shiftKasbons = kasbons.filter(
      k => k.shiftId === currentOpenShift.id || k.businessDate === currentOpenShift.businessDate
    );
    const cashKasbonOut = shiftKasbons
      .filter(k => (k.source || "cash") === "cash")
      .reduce((sum, k) => sum + Number(k.amount || 0), 0);

    const expectedCash = (currentOpenShift.openingCash || 0) + cashTotal - cashPurchaseOut - cashKasbonOut;
    const physicalCash = Number(physicalCashInput) || 0;
    const diffCash = physicalCash - expectedCash;

    return {
      totalTransactions: shiftOrders.length,
      cashTotal, qrisTotal, transferTotal, cardTotal, grandTotal,
      cashPurchaseOut, transferPurchaseOut, cashKasbonOut,
      openingCash: currentOpenShift.openingCash || 0,
      expectedCash, physicalCash, diffCash
    };
  }, [currentOpenShift, orders, purchases, kasbons, physicalCashInput]);

  const handleCloseShift = async () => {
    if (!currentOpenShift || !shiftReconciliation) return;
    if (physicalCashInput === "") {
      showToast("Masukkan jumlah uang tunai fisik hasil hitung terlebih dahulu.", "error");
      return;
    }
    const unpaidOpenBills = orders.filter(o => o.shiftId === currentOpenShift.id && o.paymentStatus === "unpaid" && o.orderStatus !== "void");
    if (unpaidOpenBills.length > 0 && currentUser.role !== "manager") {
      showToast(`Masih ada ${unpaidOpenBills.length} Open Bill belum lunas. Selesaikan atau minta Manager override.`, "error");
      return;
    }

    setShiftLoading(true);
    try {
      await updateDoc(doc(db, "shifts", currentOpenShift.id), {
        status: "closed",
        closedById: currentUser.id,
        closedByName: currentUser.name,
        closedAt: serverTimestamp(),
        closingNotes: closeShiftNotes,
        reconciliation: shiftReconciliation
      });
      await writeAuditLog({
        user: currentUser,
        action: currentUser.role === "manager" ? "OVERRIDE_CLOSE_SHIFT" : "CLOSE_SHIFT",
        target: `Shift ${currentOpenShift.businessDate}`,
        reason: closeShiftNotes || "Tutup shift normal",
        details: shiftReconciliation
      });
      setShowCloseShiftModal(false);
      setPhysicalCashInput("");
      showToast("Shift ditutup & rekonsiliasi tersimpan!", "success");
    } catch (err) {
      showToast("Gagal menutup shift: " + err.message, "error");
    } finally {
      setShiftLoading(false);
    }
  };

  // Urutkan menu otomatis berdasarkan kolom "No Urut" dari Master Menu XLS
  const filteredMenus = useMemo(() => {
    const ordered = sortMenusByOrder(menus);
    return ordered.filter(m => {
      if (m.active === false) return false;
      const matchCat = selectedCategory === "Semua" || m.category === selectedCategory;
      const matchSearch =
        (m.name || "").toLowerCase().includes(searchMenu.toLowerCase()) ||
        (m.code || "").toLowerCase().includes(searchMenu.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [menus, selectedCategory, searchMenu]);

  const addToCart = (menu) => {
    if (menu.soldOut) {
      showToast(`Menu "${menu.name}" sedang Sold Out!`, "error");
      return;
    }
    setCart(prev => {
      const idx = prev.findIndex(item => item.menuId === menu.id && !item.note);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], qty: copy[idx].qty + 1 };
        return copy;
      }
      return [...prev, {
        lineId: Date.now() + Math.random(),
        menuId: menu.id,
        code: menu.code,
        name: menu.name,
        price: menu.price,
        hpp: menu.hpp || 0,
        qty: 1,
        note: ""
      }];
    });
  };

  const updateCartQty = (lineId, delta) => {
    setCart(prev => prev.map(it => it.lineId === lineId ? { ...it, qty: it.qty + delta } : it).filter(it => it.qty > 0));
  };

  const updateCartNote = (lineId, note) => {
    setCart(prev => prev.map(it => it.lineId === lineId ? { ...it, note } : it));
  };

  const cartTotals = useMemo(() => {
    const subtotal = cart.reduce((sum, it) => sum + (it.price * it.qty), 0);
    const discountAmount = Math.round(subtotal * (Number(discountPercent) || 0) / 100);
    const afterDiscount = Math.max(0, subtotal - discountAmount);
    const serviceChargeAmount = Math.round(afterDiscount * (Number(settings.serviceChargePercent) || 0) / 100);
    const taxableBase = afterDiscount + serviceChargeAmount;
    const taxAmount = settings.taxEnabled ? Math.round(taxableBase * (Number(settings.taxPercent) || 0) / 100) : 0;
    const grandTotal = taxableBase + taxAmount;
    return { subtotal, discountAmount, serviceChargeAmount, taxAmount, grandTotal };
  }, [cart, discountPercent, settings]);

  const occupiedTableIds = useMemo(() => {
    return new Set(
      orders
        .filter(o => o.orderType === "dine_in" && o.paymentStatus === "unpaid" && o.orderStatus !== "void" && o.tableId)
        .map(o => o.tableId)
    );
  }, [orders]);

  const handleSaveOpenBill = async () => {
    if (isSubmittingOrder) return;
    if (cart.length === 0) {
      showToast("Pilih minimal 1 menu terlebih dahulu.", "error");
      return;
    }
    if (orderType !== "dine_in" && !activeOpenBillId) {
      showToast("Open Bill hanya berlaku untuk pesanan Dine In.", "error");
      return;
    }
    if (!activeOpenBillId && !selectedTableId) {
      showToast("Pilih meja Dine In dari daftar terlebih dahulu.", "error");
      return;
    }

    setIsSubmittingOrder(true);
    try {
      if (activeOpenBillId) {
        const existingBill = orders.find(o => o.id === activeOpenBillId);
        if (!existingBill) throw new Error("Data Open Bill tidak ditemukan.");
        if (existingBill.cashierId !== currentUser.id && currentUser.role !== "manager") {
          throw new Error(`Open Bill ini dikelola oleh ${existingBill.cashierName}. Minta Manager untuk mengalihkan akses.`);
        }

        const mergedItems = [...(existingBill.items || []), ...cart];
        const subtotal = mergedItems.reduce((s, it) => s + (it.price * it.qty), 0);
        const discountAmount = Math.round(subtotal * (Number(existingBill.discountPercent) || 0) / 100);
        const afterDiscount = Math.max(0, subtotal - discountAmount);
        const serviceChargeAmount = Math.round(afterDiscount * (Number(settings.serviceChargePercent) || 0) / 100);
        const taxAmount = settings.taxEnabled ? Math.round((afterDiscount + serviceChargeAmount) * (Number(settings.taxPercent) || 0) / 100) : 0;
        const grandTotal = afterDiscount + serviceChargeAmount + taxAmount;

        await updateDoc(doc(db, "orders", existingBill.id), {
          items: mergedItems,
          subtotal, discountAmount, serviceChargeAmount, taxAmount, grandTotal,
          updatedAt: serverTimestamp()
        });

        await addDoc(collection(db, "kitchen_tickets"), {
          orderId: existingBill.id,
          transactionCode: existingBill.transactionCode,
          isAdditional: true,
          tableId: existingBill.tableId,
          tableName: existingBill.tableName,
          orderType: "dine_in",
          customerName: existingBill.customerName || "",
          cashierName: currentUser.name,
          items: cart,
          generalNote,
          kitchenStatus: "queued",
          createdAt: serverTimestamp(),
          clientCreatedAt: new Date().toISOString()
        });

        showToast(`Pesanan tambahan ditambahkan ke ${existingBill.transactionCode} & dikirim ke Kitchen!`, "success");
        setActiveOpenBillId(null);
        setCart([]);
        setGeneralNote("");
        setSubTab("open_bill");
      } else {
        const tableObj = tables.find(t => t.id === selectedTableId);
        const trxCode = await generateServerTransactionCode("TRXPJ", currentOpenShift.businessDate, settings.outletCode);

        const orderPayload = {
          transactionCode: trxCode,
          outletCode: settings.outletCode || "01",
          shiftId: currentOpenShift.id,
          businessDate: currentOpenShift.businessDate,
          cashierId: currentUser.id,
          cashierName: currentUser.name,
          orderType: "dine_in",
          tableId: selectedTableId,
          tableName: tableObj ? tableObj.name : selectedTableId,
          customerName: customerName.trim() || `Meja ${tableObj?.name || selectedTableId}`,
          generalNote: generalNote.trim(),
          items: cart,
          discountPercent: Number(discountPercent) || 0,
          ...cartTotals,
          paymentStatus: "unpaid",
          orderStatus: "open_bill",
          payments: [],
          totalPaid: 0,
          changeAmount: 0,
          createdAt: serverTimestamp(),
          clientCreatedAt: new Date().toISOString()
        };

        const orderRef = await addDoc(collection(db, "orders"), orderPayload);

        await addDoc(collection(db, "kitchen_tickets"), {
          orderId: orderRef.id,
          transactionCode: trxCode,
          isAdditional: false,
          tableId: selectedTableId,
          tableName: tableObj ? tableObj.name : selectedTableId,
          orderType: "dine_in",
          customerName: orderPayload.customerName,
          cashierName: currentUser.name,
          items: cart,
          generalNote: generalNote.trim(),
          kitchenStatus: "queued",
          createdAt: serverTimestamp(),
          clientCreatedAt: new Date().toISOString()
        });

        showToast(`Open Bill ${trxCode} tersimpan & masuk ke Kitchen!`, "success");
        setCart([]);
        setSelectedTableId("");
        setCustomerName("");
        setGeneralNote("");
        setSubTab("open_bill");
      }
    } catch (err) {
      showToast("Gagal menyimpan Open Bill: " + err.message, "error");
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const openPaymentModal = (existingOrder = null) => {
    if (!existingOrder) {
      if (cart.length === 0) {
        showToast("Keranjang masih kosong.", "error");
        return;
      }
      if (orderType === "dine_in" && !selectedTableId) {
        showToast("Pilih meja Dine In terlebih dahulu.", "error");
        return;
      }
    }
    const totalToPay = existingOrder ? existingOrder.grandTotal : cartTotals.grandTotal;
    setTargetPayOrder(existingOrder);
    setPaymentsList([{
      method: "cash",
      amount: String(totalToPay),
      bank: settings.banks?.[0] || "",
      qrisConfirmed: false
    }]);
    setShowPayModal(true);
  };

  const activePayGrandTotal = targetPayOrder ? targetPayOrder.grandTotal : cartTotals.grandTotal;
  const totalEnteredPayment = useMemo(() => {
    return paymentsList.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  }, [paymentsList]);
  const changeDue = Math.max(0, totalEnteredPayment - activePayGrandTotal);
  const remainingDue = Math.max(0, activePayGrandTotal - totalEnteredPayment);

  const handleConfirmPayment = async () => {
    if (isProcessingPay) return;
    if (totalEnteredPayment < activePayGrandTotal) {
      showToast(`Nominal pembayaran masih kurang ${formatRupiah(remainingDue)}.`, "error");
      return;
    }
    const unconfirmedQris = paymentsList.find(p => p.method === "qris" && Number(p.amount) > 0 && !p.qrisConfirmed);
    if (unconfirmedQris) {
      showToast("Centang konfirmasi bahwa dana QRIS sudah masuk sebelum menyelesaikan pembayaran!", "error");
      return;
    }

    setIsProcessingPay(true);
    try {
      const cleanPayments = paymentsList
        .filter(p => Number(p.amount) > 0)
        .map(p => ({
          method: p.method,
          amount: Number(p.amount),
          bank: p.method === "transfer" ? p.bank : null,
          qrisConfirmed: p.method === "qris" ? true : null
        }));

      let finalizedOrder = null;

      if (targetPayOrder) {
        const updatePayload = {
          paymentStatus: "paid",
          orderStatus: "completed",
          payments: cleanPayments,
          totalPaid: totalEnteredPayment,
          changeAmount: changeDue,
          paidByCashierId: currentUser.id,
          paidByCashierName: currentUser.name,
          paidAt: serverTimestamp()
        };
        await updateDoc(doc(db, "orders", targetPayOrder.id), updatePayload);
        finalizedOrder = { ...targetPayOrder, ...updatePayload, paidAt: new Date() };
      } else {
        const tableObj = orderType === "dine_in" ? tables.find(t => t.id === selectedTableId) : null;
        const trxCode = await generateServerTransactionCode("TRXPJ", currentOpenShift.businessDate, settings.outletCode);

        const newOrder = {
          transactionCode: trxCode,
          outletCode: settings.outletCode || "01",
          shiftId: currentOpenShift.id,
          businessDate: currentOpenShift.businessDate,
          cashierId: currentUser.id,
          cashierName: currentUser.name,
          orderType,
          tableId: orderType === "dine_in" ? selectedTableId : null,
          tableName: tableObj ? tableObj.name : null,
          customerName: customerName.trim() || (orderType === "take_away" ? "Take Away" : `Meja ${tableObj?.name}`),
          generalNote: generalNote.trim(),
          items: cart,
          discountPercent: Number(discountPercent) || 0,
          ...cartTotals,
          paymentStatus: "paid",
          orderStatus: "completed",
          payments: cleanPayments,
          totalPaid: totalEnteredPayment,
          changeAmount: changeDue,
          createdAt: serverTimestamp(),
          paidAt: serverTimestamp(),
          clientCreatedAt: new Date().toISOString()
        };

        const orderRef = await addDoc(collection(db, "orders"), newOrder);

        await addDoc(collection(db, "kitchen_tickets"), {
          orderId: orderRef.id,
          transactionCode: trxCode,
          isAdditional: false,
          tableId: newOrder.tableId,
          tableName: newOrder.tableName || "Take Away",
          orderType,
          customerName: newOrder.customerName,
          cashierName: currentUser.name,
          items: cart,
          generalNote: generalNote.trim(),
          kitchenStatus: "queued",
          createdAt: serverTimestamp(),
          clientCreatedAt: new Date().toISOString()
        });

        finalizedOrder = { id: orderRef.id, ...newOrder, paidAt: new Date() };
        setCart([]);
        setSelectedTableId("");
        setCustomerName("");
        setGeneralNote("");
      }

      const payload = { type: "sale", record: finalizedOrder, isReprint: false };
      setLastReceiptPayload(payload);
      setShowPayModal(false);
      setTargetPayOrder(null);
      showToast(`Pembayaran Lunas (${finalizedOrder.transactionCode})!`, "success");

      if (printerMode === "bluetooth" && printerEngine.btCharacteristic) {
        try {
          await printerEngine.printRawText(formatReceiptForPrinter(payload));
          setPrintStatusMsg("Struk otomatis tercetak ke printer Bluetooth.");
        } catch (pErr) {
          setPrintStatusMsg("Transaksi tersimpan, namun cetak otomatis gagal: " + pErr.message);
        }
      }
    } catch (err) {
      showToast("Gagal memproses pembayaran: " + err.message, "error");
    } finally {
      setIsProcessingPay(false);
    }
  };

  const handleExecuteVoid = async () => {
    if (!voidTargetOrder) return;
    if (!voidReason.trim()) {
      showToast("Alasan void wajib diisi!", "error");
      return;
    }
    const requiresManager = (voidTargetOrder.grandTotal || 0) > (settings.voidApprovalLimit || 0);
    if (requiresManager && currentUser.role !== "manager") {
      if (managerOverridePin !== settings.managerAuthPin) {
        showToast(`Nominal melebihi batas ${formatRupiah(settings.voidApprovalLimit)}. Masukkan PIN otorisasi Manager yang valid!`, "error");
        return;
      }
    }

    try {
      await updateDoc(doc(db, "orders", voidTargetOrder.id), {
        orderStatus: "void",
        voidReason: voidReason.trim(),
        voidedBy: currentUser.name,
        voidApprovedByManager: requiresManager,
        voidedAt: serverTimestamp()
      });
      await writeAuditLog({
        user: currentUser,
        action: "VOID_TRANSACTION",
        target: voidTargetOrder.transactionCode,
        reason: voidReason.trim(),
        details: { grandTotal: voidTargetOrder.grandTotal, managerApproved: requiresManager }
      });
      setVoidTargetOrder(null);
      setVoidReason("");
      setManagerOverridePin("");
      showToast(`Transaksi ${voidTargetOrder.transactionCode} berhasil di-void.`, "success");
    } catch (err) {
      showToast("Gagal melakukan void: " + err.message, "error");
    }
  };

  const handleRequestCorrection = async () => {
    if (!correctionTargetOrder) return;
    if (!correctionReason.trim()) {
      showToast("Alasan koreksi wajib diisi!", "error");
      return;
    }
    try {
      await addDoc(collection(db, "correction_requests"), {
        orderId: correctionTargetOrder.id,
        transactionCode: correctionTargetOrder.transactionCode,
        originalPayments: correctionTargetOrder.payments || [],
        originalTotal: correctionTargetOrder.grandTotal,
        proposedMethod: correctionNewMethod,
        proposedAmount: Number(correctionNewAmount) || correctionTargetOrder.grandTotal,
        reason: correctionReason.trim(),
        requestedById: currentUser.id,
        requestedByName: currentUser.name,
        status: "pending",
        createdAt: serverTimestamp()
      });
      await writeAuditLog({
        user: currentUser,
        action: "REQUEST_CORRECTION",
        target: correctionTargetOrder.transactionCode,
        reason: correctionReason.trim()
      });
      setCorrectionTargetOrder(null);
      setCorrectionReason("");
      showToast("Pengajuan koreksi dikirim ke Manager untuk persetujuan.", "success");
    } catch (err) {
      showToast("Gagal mengirim koreksi: " + err.message, "error");
    }
  };

  // Pembelian Barang dengan Metode Pembayaran (Cash Laci vs Transfer Bank)
  const handleAddPurchase = async (e) => {
    e.preventDefault();
    if (!buyName.trim() || !buyPrice) {
      showToast("Nama barang dan harga beli wajib diisi.", "error");
      return;
    }
    const qtyNum = Math.max(1, Number(buyQty) || 1);
    const unitPriceNum = Number(buyPrice) || 0;
    const totalAmount = qtyNum * unitPriceNum;

    setBuySubmitting(true);
    try {
      const trxCode = await generateServerTransactionCode("TRXPL", currentOpenShift.businessDate, settings.outletCode);
      const purchasePayload = {
        transactionCode: trxCode,
        itemName: buyName.trim(),
        itemCode: buyCode.trim() || "BRG-UMUM",
        qty: qtyNum,
        unitPrice: unitPriceNum,
        price: totalAmount,
        totalAmount,
        supplier: buySupplier.trim() || "-",
        paymentMethod: buyPaymentMethod,
        bankAccount: buyPaymentMethod === "transfer" ? (buyBank || settings.banks?.[0] || "-") : null,
        notes: buyNotes.trim(),
        businessDate: currentOpenShift.businessDate,
        shiftId: currentOpenShift.id,
        recordedById: currentUser.id,
        recordedByName: currentUser.name,
        recordedRole: "kasir",
        createdAt: serverTimestamp(),
        clientCreatedAt: new Date().toISOString()
      };

      const docRef = await addDoc(collection(db, "purchases"), purchasePayload);
      await writeAuditLog({
        user: currentUser,
        action: "CREATE_PURCHASE",
        target: trxCode,
        reason: `${buyName.trim()} (${formatRupiah(totalAmount)} via ${buyPaymentMethod === "transfer" ? "Transfer" : "Cash Laci"})`
      });

      setLastReceiptPayload({
        type: "purchase",
        record: { id: docRef.id, ...purchasePayload, createdAt: new Date() },
        isReprint: false
      });

      setBuyName("");
      setBuyCode("");
      setBuyQty("1");
      setBuyPrice("");
      setBuySupplier("");
      setBuyNotes("");
      showToast(`Pembelian ${trxCode} tersimpan & tersinkron ke Manager!`, "success");
    } catch (err) {
      showToast("Gagal menyimpan pembelian: " + err.message, "error");
    } finally {
      setBuySubmitting(false);
    }
  };

  // Absensi Kasir (Check-In / Check-Out Real-Time Timestamp)
  const handleAttendanceClock = async (type) => {
    const targetUser = users.find(u => u.id === attStaffId) || currentUser;
    if (!targetUser) return;
    setAttLoading(true);
    try {
      const nowIso = new Date().toISOString();
      const todayIso = currentOpenShift?.businessDate || getLocalTodayISO();
      await addDoc(collection(db, "attendances"), {
        userId: targetUser.id,
        userName: targetUser.name,
        userRole: targetUser.role,
        type,
        status: "Hadir",
        source: "kasir_log",
        businessDate: todayIso,
        shiftId: currentOpenShift.id,
        recordedById: currentUser.id,
        recordedByName: currentUser.name,
        notes: attNotes.trim(),
        createdAt: serverTimestamp(),
        clientCreatedAt: nowIso
      });
      await writeAuditLog({
        user: currentUser,
        action: type === "check_in" ? "ATTENDANCE_CHECK_IN" : "ATTENDANCE_CHECK_OUT",
        target: targetUser.name,
        reason: attNotes.trim() || `Absensi ${type === "check_in" ? "Masuk" : "Pulang"} via Log Kasir`
      });
      setAttNotes("");
      showToast(`Absensi ${type === "check_in" ? "Masuk" : "Pulang"} ${targetUser.name} tercatat!`, "success");
    } catch (err) {
      showToast("Gagal mencatat absensi: " + err.message, "error");
    } finally {
      setAttLoading(false);
    }
  };

  // Pencairan Kasbon dengan Token 4-Digit Random — Otomatis atas nama currentUser yang login
  const handleSubmitKasbon = async (e) => {
    e.preventDefault();
    const cleanToken = kbTokenInput.trim();
    const amountNum = Number(kbAmount) || 0;
    const targetEmployee = currentUser;

    if (!targetEmployee?.id) {
      showToast("Sesi akun tidak ditemukan. Silakan login ulang.", "error");
      return;
    }
    if (amountNum <= 0) {
      showToast("Nominal kasbon harus lebih dari Rp 0.", "error");
      return;
    }
    if (!/^\d{4}$/.test(cleanToken)) {
      showToast("Masukkan kode Token otorisasi 4-digit dari Manager.", "error");
      return;
    }

    const validToken = kasbonTokens.find(
      t => t.token === cleanToken && t.status === "active"
    );
    if (!validToken) {
      showToast("Token 4-digit tidak valid atau sudah pernah digunakan!", "error");
      return;
    }
    if (validToken.employeeId && validToken.employeeId !== targetEmployee.id) {
      showToast(`Token ini diterbitkan khusus untuk ${validToken.employeeName}. Gunakan akun ${validToken.employeeName} untuk mencairkan.`, "error");
      return;
    }
    if (validToken.maxAmount && amountNum > Number(validToken.maxAmount)) {
      showToast(`Nominal melebihi batas token (${formatRupiah(validToken.maxAmount)}).`, "error");
      return;
    }

    setKbLoading(true);
    try {
      const kbCode = await generateServerTransactionCode("TRXKB", currentOpenShift.businessDate, settings.outletCode);
      await addDoc(collection(db, "kasbons"), {
        transactionCode: kbCode,
        employeeId: targetEmployee.id,
        employeeName: targetEmployee.name,
        employeeRole: targetEmployee.role,
        amount: amountNum,
        paidAmount: 0,
        remainingAmount: amountNum,
        status: "unpaid",
        source: kbSource,
        bankAccount: kbSource === "transfer" ? (kbBank || settings.banks?.[0] || "-") : null,
        tokenUsed: cleanToken,
        tokenId: validToken.id,
        authorizedByName: validToken.createdByName || "Manager",
        notes: kbNotes.trim(),
        businessDate: currentOpenShift.businessDate,
        shiftId: currentOpenShift.id,
        cashierId: currentUser.id,
        cashierName: currentUser.name,
        createdAt: serverTimestamp(),
        clientCreatedAt: new Date().toISOString()
      });

      // Hanguskan token 4-digit agar tidak bisa dipakai dua kali
      await updateDoc(doc(db, "kasbon_tokens", validToken.id), {
        status: "used",
        usedAt: serverTimestamp(),
        usedByCashier: currentUser.name,
        usedForKasbonCode: kbCode,
        usedAmount: amountNum
      });

      await writeAuditLog({
        user: currentUser,
        action: "CREATE_KASBON",
        target: `${kbCode} (${targetEmployee.name})`,
        reason: `Kasbon ${formatRupiah(amountNum)} (${kbSource === "cash" ? "Laci Kasir" : "Transfer"}) - Token #${cleanToken}`
      });

      setKbAmount("");
      setKbTokenInput("");
      setKbNotes("");
      showToast(`Kasbon atas nama ${targetEmployee.name} sebesar ${formatRupiah(amountNum)} berhasil dicairkan!`, "success");
    } catch (err) {
      showToast("Gagal memproses kasbon: " + err.message, "error");
    } finally {
      setKbLoading(false);
    }
  };

  const handleCalcPress = (btn) => {
    if (!isNaN(btn) || btn === ".") {
      if (calcResetNext) {
        setCalcDisplay(btn === "." ? "0." : btn);
        setCalcResetNext(false);
      } else {
        if (btn === "." && calcDisplay.includes(".")) return;
        setCalcDisplay(calcDisplay === "0" && btn !== "." ? btn : calcDisplay + btn);
      }
    } else if (btn === "C") {
      setCalcDisplay("0"); setCalcPrev(null); setCalcOp(null);
    } else if (btn === "⌫") {
      setCalcDisplay(calcDisplay.length > 1 ? calcDisplay.slice(0, -1) : "0");
    } else if (["+", "-", "×", "÷"].includes(btn)) {
      setCalcPrev(parseFloat(calcDisplay));
      setCalcOp(btn);
      setCalcResetNext(true);
    } else if (btn === "=" && calcOp && calcPrev !== null) {
      const curr = parseFloat(calcDisplay);
      let res = 0;
      if (calcOp === "+") res = calcPrev + curr;
      if (calcOp === "-") res = calcPrev - curr;
      if (calcOp === "×") res = calcPrev * curr;
      if (calcOp === "÷") res = curr === 0 ? 0 : calcPrev / curr;
      setCalcDisplay(String(Number(res.toFixed(4))));
      setCalcPrev(null); setCalcOp(null); setCalcResetNext(true);
    }
  };

  if (!currentOpenShift) {
    return (
      <div className="min-h-screen flex flex-col dark:bg-slate-950">
        <SharedHeader
          currentUser={currentUser} roleTitle="Log Kasir" activeShift={null}
          darkMode={darkMode} setDarkMode={setDarkMode} isOnline={isOnline} hasPendingSync={hasPendingSync}
          onRefreshData={onRefreshData} onLockScreen={onLockScreen} onLogout={onLogout}
        />
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-3xl p-6 sm:p-8 animate-enter">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-brand-500/20 to-indigo-500/20 ring-1 ring-brand-500/30 text-brand-600 dark:text-brand-400 flex items-center justify-center mb-4">
              <Clock className="w-6 h-6" />
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white">Buka Shift Operasional</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Belum ada shift aktif pada outlet ini. Buka shift untuk mulai mencatat transaksi.
            </p>

            <form onSubmit={handleOpenShift} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Nama Kasir Pembuka</label>
                <input type="text" value={currentUser.name} disabled className="w-full px-3.5 py-2.5 rounded-xl bg-white/60 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-sm font-bold opacity-80" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Tanggal Bisnis / Shift</label>
                <input type="date" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} required className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Jadwal Shift</label>
                <select value={shiftSchedule} onChange={(e) => setShiftSchedule(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500">
                  <option>Pagi (08:00 - 16:00)</option>
                  <option>Siang/Sore (14:00 - 22:00)</option>
                  <option>Full Day (09:00 - 22:00)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Modal Awal Laci Kas (Rp)</label>
                <input type="number" min="0" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} required className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-brand-500" />
                <p className="text-xs text-brand-600 dark:text-brand-400 font-semibold mt-1">{formatRupiah(openingCash)}</p>
              </div>
              <button type="submit" disabled={shiftLoading} className="w-full py-3 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white font-bold text-sm shadow-lg shadow-brand-600/25 transition-all hover:-translate-y-0.5 active:scale-95">
                {shiftLoading ? "Membuka Shift..." : "Mulai Shift Operasional"}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const navItems = [
    { id: "menu", label: "Menu", Icon: UtensilsCrossed },
    { id: "open_bill", label: "Open Bill", Icon: ReceiptText, badge: orders.filter(o => o.paymentStatus === "unpaid" && o.orderStatus !== "void").length },
    { id: "history", label: "History Penjualan", Icon: History },
    { id: "pembelian", label: "Pembelian Barang", Icon: ShoppingBag },
    { id: "absensi", label: "Absensi Karyawan", Icon: UserCheck },
    { id: "kasbon", label: "Kasbon (Token)", Icon: Wallet },
    { id: "kalkulator", label: "Kalkulator Digital", Icon: Calculator },
    { id: "cetak", label: "Cetak Struk", Icon: Printer }
  ];

  const openBillsList = orders.filter(o => o.paymentStatus === "unpaid" && o.orderStatus !== "void");
  const shiftSalesHistory = orders.filter(o => o.businessDate === currentOpenShift.businessDate && (
    o.transactionCode?.toLowerCase().includes(historySearch.toLowerCase()) ||
    o.customerName?.toLowerCase().includes(historySearch.toLowerCase())
  ));
  const shiftPurchasesList = purchases.filter(p => p.businessDate === currentOpenShift.businessDate);
  const shiftAttendancesList = attendances.filter(a => a.businessDate === currentOpenShift.businessDate);
  const shiftKasbonsList = kasbons.filter(k => k.businessDate === currentOpenShift.businessDate);

  return (
    <div className="min-h-screen flex flex-col dark:bg-slate-950">
      <SharedHeader
        currentUser={currentUser} roleTitle="Log Kasir" activeShift={currentOpenShift}
        darkMode={darkMode} setDarkMode={setDarkMode} isOnline={isOnline} hasPendingSync={hasPendingSync}
        onRefreshData={onRefreshData} onLockScreen={onLockScreen} onLogout={onLogout}
      />

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Glass Sidebar Navigation */}
        <aside className="w-full lg:w-64 glass-panel dark:bg-slate-900/75 dark:border-slate-800/80 border-b lg:border-b-0 lg:border-r p-2.5 lg:p-4 flex lg:flex-col justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
          <div className="flex lg:flex-col gap-1.5 min-w-max lg:min-w-0">
            {navItems.map(item => {
              const IconComp = item.Icon;
              const isActive = subTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setSubTab(item.id)}
                  className={`px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-between gap-2 transition-all duration-200 whitespace-nowrap ${
                    isActive
                      ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-lg shadow-brand-600/25 scale-[1.01]"
                      : "text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/70 hover:text-brand-600"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <IconComp className={`w-4 h-4 ${isActive ? "text-white" : "text-slate-400 group-hover:text-brand-600"}`} />
                    <span>{item.label}</span>
                  </span>
                  {item.badge > 0 && (
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                      isActive ? "bg-white text-brand-700" : "bg-brand-500/15 text-brand-700 dark:bg-brand-900 dark:text-brand-300"
                    }`}>
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => setShowCloseShiftModal(true)}
            className="px-3.5 py-2.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 dark:bg-slate-800/90 dark:hover:bg-slate-700 backdrop-blur-md text-white text-xs font-bold flex items-center justify-center gap-2 shrink-0 shadow-md transition-all hover:-translate-y-0.5 active:scale-95"
          >
            <LockKeyhole className="w-3.5 h-3.5 text-amber-400" />
            <span>Tutup Shift</span>
          </button>
        </aside>

        <main className="flex-1 overflow-y-auto p-3 sm:p-5">
          {subTab === "menu" && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 h-full animate-enter">
              <div className="xl:col-span-7 flex flex-col gap-4">
                {activeOpenBillId && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 backdrop-blur-md dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-700 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-extrabold uppercase text-amber-800 dark:text-amber-300">Mode Pesanan Tambahan Open Bill</p>
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        Menambah item ke kode transaksi: <strong>{orders.find(o => o.id === activeOpenBillId)?.transactionCode}</strong>
                      </p>
                    </div>
                    <button
                      onClick={() => { setActiveOpenBillId(null); setCart([]); }}
                      className="px-3 py-1.5 rounded-xl bg-amber-200/80 hover:bg-amber-300 dark:bg-amber-800 text-xs font-bold text-amber-950 dark:text-white transition"
                    >
                      Batal Tambah
                    </button>
                  </div>
                )}

                {/* Search & Category Filter */}
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Cari nama atau kode menu..."
                      value={searchMenu}
                      onChange={(e) => setSearchMenu(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border border-white/80 dark:border-slate-800 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500 transition"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                    {["Semua", ...categories].map(cat => (
                      <button
                        key={cat}
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                          selectedCategory === cat
                            ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-md shadow-brand-600/20"
                            : "glass-btn dark:bg-slate-900/70 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-brand-600"
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredMenus.length === 0 ? (
                  <div className="p-10 text-center glass-panel dark:bg-slate-900/70 dark:border-slate-800 rounded-2xl text-sm text-slate-400">
                    Menu tidak ditemukan pada kategori ini.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {filteredMenus.map((menu, idx) => (
                      <button
                        key={menu.id}
                        onClick={() => addToCart(menu)}
                        disabled={menu.soldOut}
                        style={{ animationDelay: `${Math.min(idx * 25, 250)}ms` }}
                        className={`animate-enter p-3.5 rounded-2xl text-left flex flex-col justify-between group ${
                          menu.soldOut
                            ? "bg-slate-100/70 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 opacity-60 cursor-not-allowed"
                            : "glass-card dark:bg-slate-900/75 dark:border-slate-800/90 active:scale-[0.98]"
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1 mb-1.5">
                            <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-brand-500/10 dark:bg-brand-950 text-brand-700 dark:text-brand-300 ring-1 ring-brand-500/20">
                              {menu.code}
                            </span>
                            {menu.soldOut ? (
                              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300">
                                Sold Out
                              </span>
                            ) : (
                              <span className="w-6 h-6 rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                <Plus className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </div>
                          <h4 className="font-bold text-sm text-slate-900 dark:text-white line-clamp-2 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                            {menu.name}
                          </h4>
                          <p className="text-[11px] text-slate-400 mt-0.5">{menu.category}</p>
                        </div>
                        <p className="mt-3 text-sm font-extrabold text-brand-600 dark:text-brand-400">
                          {formatRupiah(menu.price)}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Glass Order Panel */}
              <div className="xl:col-span-5 glass-panel dark:bg-slate-900/75 dark:border-slate-800/90 rounded-2xl p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <ShoppingBasket className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                      <h3 className="font-extrabold text-base">Detail Pesanan</h3>
                    </div>
                    {cart.length > 0 && (
                      <button onClick={() => setCart([])} className="inline-flex items-center gap-1 text-xs font-bold text-rose-500 hover:text-rose-600 transition">
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Kosongkan</span>
                      </button>
                    )}
                  </div>

                  {!activeOpenBillId && (
                    <div className="mt-3 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-200/60 dark:bg-slate-800/80">
                        <button
                          type="button"
                          onClick={() => setOrderType("dine_in")}
                          className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                            orderType === "dine_in"
                              ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-md"
                              : "text-slate-600 dark:text-slate-300 hover:text-slate-900"
                          }`}
                        >
                          <UtensilsCrossed className="w-3.5 h-3.5" />
                          <span>Dine In</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setOrderType("take_away")}
                          className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                            orderType === "take_away"
                              ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-md"
                              : "text-slate-600 dark:text-slate-300 hover:text-slate-900"
                          }`}
                        >
                          <ShoppingBag className="w-3.5 h-3.5" />
                          <span>Take Away</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {orderType === "dine_in" && (
                          <select
                            value={selectedTableId}
                            onChange={(e) => setSelectedTableId(e.target.value)}
                            className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-brand-500"
                          >
                            <option value="">-- Pilih Meja --</option>
                            {tables.map(t => (
                              <option key={t.id} value={t.id} disabled={occupiedTableIds.has(t.id)}>
                                {t.name} ({t.area}) {occupiedTableIds.has(t.id) ? "[Terisi]" : ""}
                              </option>
                            ))}
                          </select>
                        )}
                        <input
                          type="text"
                          placeholder="Nama Pelanggan / Pesanan"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          className={`px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500 ${orderType === "take_away" ? "sm:col-span-2" : ""}`}
                        />
                      </div>
                    </div>
                  )}

                  <div className="mt-3 max-h-64 overflow-y-auto space-y-2.5 pr-1">
                    {cart.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-400">
                        Belum ada menu dipilih. Klik kartu menu di sebelah kiri.
                      </div>
                    ) : (
                      cart.map(item => (
                        <div key={item.lineId} className="p-2.5 rounded-xl bg-white/75 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 shadow-sm">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate">{item.name}</p>
                              <p className="text-[11px] text-brand-600 dark:text-brand-400 font-semibold">
                                {formatRupiah(item.price)} x {item.qty} = {formatRupiah(item.price * item.qty)}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button onClick={() => updateCartQty(item.lineId, -1)} className="w-7 h-7 rounded-lg glass-btn dark:bg-slate-700 dark:border-slate-600 font-bold text-xs">
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-6 text-center text-xs font-extrabold">{item.qty}</span>
                              <button onClick={() => updateCartQty(item.lineId, 1)} className="w-7 h-7 rounded-lg bg-brand-600 hover:bg-brand-700 text-white flex items-center justify-center font-bold text-xs shadow-sm transition">
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                          <input
                            type="text"
                            placeholder="Catatan item (misal: pedas, tanpa es)..."
                            value={item.note}
                            onChange={(e) => updateCartNote(item.lineId, e.target.value)}
                            className="mt-2 w-full px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-[11px] focus:outline-none focus:ring-1 focus:ring-brand-500"
                          />
                        </div>
                      ))
                    )}
                  </div>

                  <div className="mt-3 space-y-2">
                    <input
                      type="text"
                      placeholder="Catatan umum pesanan untuk Kitchen..."
                      value={generalNote}
                      onChange={(e) => setGeneralNote(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                    {!activeOpenBillId && (
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 font-semibold">Diskon (%)</span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={discountPercent}
                          onChange={(e) => setDiscountPercent(e.target.value)}
                          className="w-20 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-right font-bold"
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-500">
                    <span>Subtotal</span>
                    <span className="font-semibold">{formatRupiah(cartTotals.subtotal)}</span>
                  </div>
                  {cartTotals.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Diskon ({discountPercent}%)</span>
                      <span>-{formatRupiah(cartTotals.discountAmount)}</span>
                    </div>
                  )}
                  {cartTotals.serviceChargeAmount > 0 && (
                    <div className="flex justify-between text-slate-500">
                      <span>Service Charge ({settings.serviceChargePercent}%)</span>
                      <span>{formatRupiah(cartTotals.serviceChargeAmount)}</span>
                    </div>
                  )}
                  {cartTotals.taxAmount > 0 && (
                    <div className="flex justify-between text-slate-500">
                      <span>Pajak ({settings.taxPercent}%)</span>
                      <span>{formatRupiah(cartTotals.taxAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-extrabold text-slate-900 dark:text-white pt-1">
                    <span>Total Tagihan</span>
                    <span className="text-brand-600 dark:text-brand-400">{formatRupiah(cartTotals.grandTotal)}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                    {(orderType === "dine_in" || activeOpenBillId) && (
                      <button
                        type="button"
                        disabled={isSubmittingOrder || cart.length === 0}
                        onClick={handleSaveOpenBill}
                        className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                          activeOpenBillId
                            ? "sm:col-span-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white shadow-md"
                            : "bg-brand-500/12 hover:bg-brand-500/20 disabled:opacity-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300 ring-1 ring-brand-500/25"
                        }`}
                      >
                        {activeOpenBillId ? <Plus className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                        <span>{isSubmittingOrder ? "Mengirim..." : activeOpenBillId ? "Kirim Pesanan Tambahan ke Kitchen" : "Simpan Open Bill"}</span>
                      </button>
                    )}
                    {!activeOpenBillId && (
                      <button
                        type="button"
                        disabled={cart.length === 0}
                        onClick={() => openPaymentModal(null)}
                        className={`${orderType === "take_away" ? "sm:col-span-2" : ""} py-3 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-brand-600/25 transition-all hover:-translate-y-0.5 active:scale-95`}
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Bayar Sekarang</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {subTab === "open_bill" && (
            <div className="space-y-4 animate-enter">
              <div>
                <h2 className="text-lg font-extrabold">Daftar Open Bill Aktif</h2>
                <p className="text-xs text-slate-500">Pesanan Dine In berjalan yang dapat ditambah menu atau dilunasi kapan saja.</p>
              </div>

              {openBillsList.length === 0 ? (
                <div className="p-12 text-center glass-panel dark:bg-slate-900/70 dark:border-slate-800 rounded-2xl text-sm text-slate-400">
                  Tidak ada Open Bill yang sedang berjalan saat ini.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {openBillsList.map((bill, idx) => {
                    const isOwner = bill.cashierId === currentUser.id || currentUser.role === "manager";
                    return (
                      <div
                        key={bill.id}
                        style={{ animationDelay: `${idx * 45}ms` }}
                        className="animate-enter glass-card dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-brand-600 to-indigo-600 text-white text-xs font-extrabold shadow-sm">
                              {bill.tableName}
                            </span>
                            <span className="text-xs font-mono font-bold text-slate-500">{bill.transactionCode}</span>
                          </div>
                          <h4 className="mt-2.5 font-bold text-sm">{bill.customerName}</h4>
                          <p className="text-[11px] text-slate-400">Kasir Pembuka: {bill.cashierName}</p>

                          <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 space-y-1 max-h-36 overflow-y-auto">
                            {(bill.items || []).map((it, i) => (
                              <div key={i} className="flex justify-between text-xs">
                                <span className="truncate">{it.qty}x {it.name}</span>
                                <span className="font-semibold shrink-0">{formatRupiah(it.price * it.qty)}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-800">
                          <div className="flex justify-between items-center mb-3">
                            <span className="text-xs text-slate-500">Total Sementara</span>
                            <span className="text-base font-extrabold text-brand-600 dark:text-brand-400">{formatRupiah(bill.grandTotal)}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              disabled={!isOwner}
                              onClick={() => {
                                setActiveOpenBillId(bill.id);
                                setOrderType("dine_in");
                                setCart([]);
                                setSubTab("menu");
                              }}
                              title={!isOwner ? `Hanya dikelola oleh ${bill.cashierName}` : "Tambah pesanan ke meja ini"}
                              className="py-2 rounded-xl bg-amber-500/12 hover:bg-amber-500/20 disabled:opacity-40 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800 text-xs font-bold flex items-center justify-center gap-1 transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Tambah Menu</span>
                            </button>
                            <button
                              onClick={() => openPaymentModal(bill)}
                              className="py-2 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1 shadow-md transition"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Bayar Lunas</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {subTab === "history" && (
            <div className="space-y-4 animate-enter">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold">History Penjualan Shift ({currentOpenShift.businessDate})</h2>
                  <p className="text-xs text-slate-500">Transaksi tercatat permanen. Cetak ulang struk tersedia di setiap transaksi.</p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Cari kode TRXPJ atau nama..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    className="pl-8 pr-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border border-white/80 dark:border-slate-800 text-xs w-full shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-500 uppercase font-bold border-b border-slate-200/80 dark:border-slate-800">
                    <tr>
                      <th className="p-3">Kode Transaksi</th>
                      <th className="p-3">Tipe / Meja</th>
                      <th className="p-3">Kasir</th>
                      <th className="p-3">Total</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {shiftSalesHistory.map(ord => (
                      <tr key={ord.id} className="hover:bg-white/60 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="p-3 font-mono font-bold text-brand-600 dark:text-brand-400">{ord.transactionCode}</td>
                        <td className="p-3">{ord.orderType === "dine_in" ? `Dine In (${ord.tableName})` : "Take Away"}</td>
                        <td className="p-3">{ord.cashierName}</td>
                        <td className="p-3 font-extrabold">{formatRupiah(ord.grandTotal)}</td>
                        <td className="p-3">
                          {ord.orderStatus === "void" ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 font-bold">VOID</span>
                          ) : ord.paymentStatus === "paid" ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">LUNAS</span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">OPEN BILL</span>
                          )}
                        </td>
                        <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => { setLastReceiptPayload({ type: "sale", record: ord, isReprint: true }); setSubTab("cetak"); }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg glass-btn dark:bg-slate-800 dark:border-slate-700 font-bold hover:text-brand-600"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Struk</span>
                          </button>
                          {ord.orderStatus !== "void" && (
                            <>
                              {ord.paymentStatus === "paid" && (
                                <button
                                  onClick={() => {
                                    setCorrectionTargetOrder(ord);
                                    setCorrectionNewAmount(String(ord.grandTotal));
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-500/12 hover:bg-blue-500/20 text-blue-700 dark:bg-blue-950 dark:text-blue-300 font-bold transition"
                                >
                                  <FileEdit className="w-3 h-3" />
                                  <span>Koreksi</span>
                                </button>
                              )}
                              <button
                                onClick={() => setVoidTargetOrder(ord)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:bg-rose-950 dark:text-rose-300 font-bold transition"
                              >
                                <Ban className="w-3 h-3" />
                                <span>Void</span>
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subTab === "pembelian" && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 animate-enter">
              <div className="xl:col-span-5 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-brand-500/15 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold">Catat Pembelian Barang</h2>
                    <p className="text-xs text-slate-500">Kode otomatis <strong>TRXPL</strong> & pilih sumber dana.</p>
                  </div>
                </div>

                <form onSubmit={handleAddPurchase} className="mt-4 space-y-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Nama Barang</label>
                    <input type="text" required value={buyName} onChange={(e) => setBuyName(e.target.value)} placeholder="Contoh: Es Batu Kristal 10kg" className="w-full px-3.5 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-sm" />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Kode Barang</label>
                      <input type="text" value={buyCode} onChange={(e) => setBuyCode(e.target.value)} placeholder="BHN-01" className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Toko / Supplier</label>
                      <input type="text" value={buySupplier} onChange={(e) => setBuySupplier(e.target.value)} placeholder="Opsional" className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Qty</label>
                      <input type="number" min="1" required value={buyQty} onChange={(e) => setBuyQty(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-sm font-bold" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Harga Satuan (Rp)</label>
                      <input type="number" min="1" required value={buyPrice} onChange={(e) => setBuyPrice(e.target.value)} placeholder="25000" className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-sm font-mono font-bold" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Metode Pembayaran</label>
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
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Rekening Bank Pengirim</label>
                      <select value={buyBank} onChange={(e) => setBuyBank(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-semibold">
                        {(settings.banks || []).map((b, i) => <option key={i} value={b}>{b}</option>)}
                      </select>
                    </div>
                  )}

                  <input type="text" value={buyNotes} onChange={(e) => setBuyNotes(e.target.value)} placeholder="Keterangan tambahan (opsional)..." className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />

                  <div className="p-3 rounded-xl bg-brand-500/10 dark:bg-brand-950/40 flex justify-between items-center text-xs">
                    <span className="font-bold text-slate-600 dark:text-slate-300">Total Pembelian:</span>
                    <span className="text-base font-extrabold text-brand-600 dark:text-brand-400">
                      {formatRupiah((Math.max(1, Number(buyQty) || 1)) * (Number(buyPrice) || 0))}
                    </span>
                  </div>

                  <button type="submit" disabled={buySubmitting} className="w-full py-3 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white font-bold text-xs shadow-lg shadow-brand-600/20 transition">
                    {buySubmitting ? "Menyimpan..." : "Simpan Pembelian & Siapkan Struk"}
                  </button>
                </form>
              </div>

              <div className="xl:col-span-7 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 flex flex-col">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-base font-extrabold">Riwayat Pembelian Shift ({currentOpenShift.businessDate})</h3>
                    <p className="text-xs text-slate-500">Klik tombol Struk untuk mencetak bukti pembelian barang.</p>
                  </div>
                </div>

                <div className="overflow-x-auto flex-1">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-500 uppercase font-bold border-b border-slate-200/80 dark:border-slate-800">
                      <tr>
                        <th className="p-2.5">Kode</th>
                        <th className="p-2.5">Barang</th>
                        <th className="p-2.5">Metode</th>
                        <th className="p-2.5">Total</th>
                        <th className="p-2.5 text-right">Struk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                      {shiftPurchasesList.length === 0 ? (
                        <tr><td colSpan="5" className="p-8 text-center text-slate-400">Belum ada pembelian pada shift ini.</td></tr>
                      ) : shiftPurchasesList.map(p => (
                        <tr key={p.id} className="hover:bg-white/60 dark:hover:bg-slate-800/40">
                          <td className="p-2.5 font-mono font-bold text-brand-600">{p.transactionCode}</td>
                          <td className="p-2.5">
                            <p className="font-bold">{p.itemName}</p>
                            <p className="text-[11px] text-slate-400">{p.qty || 1}x • {p.recordedByName}</p>
                          </td>
                          <td className="p-2.5">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              p.paymentMethod === "transfer"
                                ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                                : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            }`}>
                              {p.paymentMethod === "transfer" ? "Transfer" : "Cash Laci"}
                            </span>
                          </td>
                          <td className="p-2.5 font-extrabold">{formatRupiah(p.totalAmount ?? p.price)}</td>
                          <td className="p-2.5 text-right">
                            <button
                              onClick={() => { setLastReceiptPayload({ type: "purchase", record: p, isReprint: true }); setSubTab("cetak"); }}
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
            </div>
          )}

          {subTab === "absensi" && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 animate-enter">
              <div className="xl:col-span-5 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold">Absensi Kasir & Kru Shift</h2>
                    <p className="text-xs text-slate-500">Timestamp otomatis tercatat & sinkron ke Log Manager.</p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Pilih Nama Karyawan</label>
                  <select value={attStaffId} onChange={(e) => setAttStaffId(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-sm font-bold">
                    {users.filter(u => u.active !== false).map(u => (
                      <option key={u.id} value={u.id}>{u.name} ({u.role.toUpperCase()})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Catatan Shift (Opsional)</label>
                  <input type="text" value={attNotes} onChange={(e) => setAttNotes(e.target.value)} placeholder="Contoh: Shift Pagi tepat waktu" className="w-full px-3.5 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={attLoading}
                    onClick={() => handleAttendanceClock("check_in")}
                    className="py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-600/20 transition"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Absen Masuk</span>
                  </button>
                  <button
                    type="button"
                    disabled={attLoading}
                    onClick={() => handleAttendanceClock("check_out")}
                    className="py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-amber-500/20 transition"
                  >
                    <LogOutIcon className="w-4 h-4" />
                    <span>Absen Pulang</span>
                  </button>
                </div>
              </div>

              <div className="xl:col-span-7 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                <h3 className="text-base font-extrabold mb-3">Log Absensi Hari Ini ({currentOpenShift.businessDate})</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-500 uppercase font-bold border-b border-slate-200/80 dark:border-slate-800">
                      <tr>
                        <th className="p-2.5">Waktu</th>
                        <th className="p-2.5">Karyawan</th>
                        <th className="p-2.5">Jenis</th>
                        <th className="p-2.5">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                      {shiftAttendancesList.length === 0 ? (
                        <tr><td colSpan="4" className="p-8 text-center text-slate-400">Belum ada catatan absensi hari ini.</td></tr>
                      ) : shiftAttendancesList.map(a => (
                        <tr key={a.id} className="hover:bg-white/60 dark:hover:bg-slate-800/40">
                          <td className="p-2.5 font-mono">{formatDateTime(a.createdAt || a.clientCreatedAt)}</td>
                          <td className="p-2.5 font-bold">{a.userName}</td>
                          <td className="p-2.5">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              a.type === "check_in"
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            }`}>
                              {a.type === "check_in" ? "MASUK" : a.type === "check_out" ? "PULANG" : a.status}
                            </span>
                          </td>
                          <td className="p-2.5 text-slate-500">{a.notes || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {subTab === "kasbon" && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 animate-enter">
              <div className="xl:col-span-5 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-600 flex items-center justify-center">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold">Pencairan Kasbon Karyawan</h2>
                    <p className="text-xs text-slate-500">Wajib memakai Token 4-Digit dari Manager.</p>
                  </div>
                </div>

                <form onSubmit={handleSubmitKasbon} className="mt-4 space-y-3.5">
                  {/* Identitas Penerima Kasbon Terkunci Otomatis ke Akun Login */}
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                      Penerima Kasbon (Terkunci ke Akun Login)
                    </label>
                    <div className="px-3.5 py-2.5 rounded-xl bg-indigo-500/10 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {currentUser?.name}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-extrabold uppercase shrink-0">
                        {currentUser?.role}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Untuk mencegah penyalahgunaan nama, kasbon otomatis tercatat atas nama akun yang login dengan PIN pribadi.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Nominal Kasbon (Rp)</label>
                    <input type="number" min="1000" required value={kbAmount} onChange={(e) => setKbAmount(e.target.value)} placeholder="100000" className="w-full px-3.5 py-2.5 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-sm font-mono font-bold" />
                    {kbAmount && <p className="text-xs font-bold text-brand-600 mt-1">{formatRupiah(kbAmount)}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Sumber Dana Kasbon</label>
                    <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-200/60 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setKbSource("cash")}
                        className={`py-2 rounded-lg text-xs font-bold transition ${kbSource === "cash" ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow" : "text-slate-600 dark:text-slate-300"}`}
                      >
                        Tunai (Laci Kasir)
                      </button>
                      <button
                        type="button"
                        onClick={() => setKbSource("transfer")}
                        className={`py-2 rounded-lg text-xs font-bold transition ${kbSource === "transfer" ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow" : "text-slate-600 dark:text-slate-300"}`}
                      >
                        Transfer Bank
                      </button>
                    </div>
                  </div>

                  {kbSource === "transfer" && (
                    <select value={kbBank} onChange={(e) => setKbBank(e.target.value)} className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs font-semibold">
                      {(settings.banks || []).map((b, i) => <option key={i} value={b}>{b}</option>)}
                    </select>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase mb-1 flex items-center gap-1">
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Token Otorisasi Manager (4 Digit)</span>
                    </label>
                    <input
                      type="text"
                      maxLength="4"
                      required
                      value={kbTokenInput}
                      onChange={(e) => setKbTokenInput(e.target.value.replace(/\D/g, ""))}
                      placeholder="Contoh: 4829"
                      className="w-full px-3.5 py-2.5 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-center text-lg tracking-[0.45em] font-mono font-extrabold"
                    />
                  </div>

                  <input type="text" value={kbNotes} onChange={(e) => setKbNotes(e.target.value)} placeholder="Keperluan kasbon (opsional)..." className="w-full px-3 py-2 rounded-xl glass-input dark:bg-slate-800 dark:border-slate-700 text-xs" />

                  <button type="submit" disabled={kbLoading} className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-brand-600 hover:from-indigo-700 hover:to-brand-700 text-white font-bold text-xs shadow-lg transition">
                    {kbLoading ? "Memvalidasi Token..." : `Verifikasi Token & Cairkan (${currentUser?.name})`}
                  </button>
                </form>
              </div>

              <div className="xl:col-span-7 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5">
                <h3 className="text-base font-extrabold mb-3">Kasbon Tercatat Shift Ini ({currentOpenShift.businessDate})</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-500 uppercase font-bold border-b border-slate-200/80 dark:border-slate-800">
                      <tr>
                        <th className="p-2.5">Kode</th>
                        <th className="p-2.5">Karyawan</th>
                        <th className="p-2.5">Sumber</th>
                        <th className="p-2.5">Nominal</th>
                        <th className="p-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                      {shiftKasbonsList.length === 0 ? (
                        <tr><td colSpan="5" className="p-8 text-center text-slate-400">Belum ada pencairan kasbon pada shift ini.</td></tr>
                      ) : shiftKasbonsList.map(k => (
                        <tr key={k.id} className="hover:bg-white/60 dark:hover:bg-slate-800/40">
                          <td className="p-2.5 font-mono font-bold text-indigo-600">{k.transactionCode}</td>
                          <td className="p-2.5 font-bold">{k.employeeName}</td>
                          <td className="p-2.5">{k.source === "transfer" ? "Transfer" : "Cash Laci"}</td>
                          <td className="p-2.5 font-extrabold">{formatRupiah(k.amount)}</td>
                          <td className="p-2.5">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              k.status === "paid"
                                ? "bg-emerald-500/15 text-emerald-700"
                                : "bg-amber-500/15 text-amber-700"
                            }`}>
                              {k.status === "paid" ? "LUNAS" : "BELUM LUNAS"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {subTab === "kalkulator" && (
            <div className="max-w-sm mx-auto glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-3xl p-6 animate-enter">
              <div className="flex items-center justify-between mb-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-brand-600 dark:text-brand-400">
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Kalkulator Digital</span>
                </span>
                <span className="text-xs text-slate-400">{calcPrev !== null ? `${calcPrev} ${calcOp || ""}` : "Solusi.id"}</span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900/95 backdrop-blur-md text-right font-mono text-3xl font-extrabold text-white overflow-x-auto mb-4 shadow-inner">
                {calcDisplay}
              </div>
              <div className="grid grid-cols-4 gap-2.5">
                {["C", "⌫", "÷", "×", "7", "8", "9", "-", "4", "5", "6", "+", "1", "2", "3", "=", "0", "."].map(btn => (
                  <button
                    key={btn}
                    onClick={() => handleCalcPress(btn)}
                    className={`py-3.5 rounded-2xl font-bold text-base active:scale-95 transition-all ${
                      btn === "="
                        ? "col-span-2 bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-lg shadow-brand-600/30"
                        : ["+", "-", "×", "÷"].includes(btn)
                        ? "bg-brand-500/15 text-brand-700 dark:bg-brand-950 dark:text-brand-300"
                        : btn === "C"
                        ? "bg-rose-500/15 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                        : "glass-btn dark:bg-slate-800 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                    }`}
                  >
                    {btn}
                  </button>
                ))}
              </div>
            </div>
          )}

          {subTab === "cetak" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-enter">
              <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <Printer className="w-4 h-4 text-brand-600" />
                  <span>Pengaturan Printer Struk Kasir</span>
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "browser", label: "Sistem / USB" },
                    { id: "bluetooth", label: "Bluetooth BLE" },
                    { id: "lan", label: "LAN / Network" }
                  ].map(m => (
                    <button
                      key={m.id}
                      onClick={() => setPrinterMode(m.id)}
                      className={`py-2.5 rounded-xl text-xs font-bold border transition-all ${
                        printerMode === m.id
                          ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white border-transparent shadow-md"
                          : "glass-btn dark:bg-slate-800 dark:border-slate-700"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {printerMode === "bluetooth" && (
                  <div className="p-3.5 rounded-xl bg-brand-500/10 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-800 space-y-2.5">
                    <p className="text-xs font-semibold">
                      Status Bluetooth: <strong>{btConnectedName ? `Terhubung (${btConnectedName})` : "Belum terhubung"}</strong>
                    </p>
                    <button
                      onClick={async () => {
                        try {
                          const name = await printerEngine.connectBluetooth();
                          setBtConnectedName(name);
                          showToast(`Terhubung ke ${name}`, "success");
                        } catch (err) {
                          showToast(err.message, "error");
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 text-white text-xs font-bold shadow-md hover:-translate-y-0.5 transition"
                    >
                      <Bluetooth className="w-3.5 h-3.5" />
                      <span>Hubungkan Printer Bluetooth</span>
                    </button>
                  </div>
                )}

                {printerMode === "lan" && (
                  <div className="p-3.5 rounded-xl bg-white/70 dark:bg-slate-800/80 space-y-2">
                    <label className="block text-xs font-bold">Alamat IP Printer LAN (Port 9100)</label>
                    <input type="text" value={lanPrinterIp} onChange={(e) => setLanPrinterIp(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono" />
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Catatan teknis: Browser web tidak dapat mengirim raw TCP socket langsung ke port 9100 tanpa bridge lokal. Gunakan mode <strong>Sistem / USB</strong> agar diarahkan ke driver printer LAN OS Anda.
                    </p>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-white/60 dark:bg-slate-800/70 text-xs space-y-1.5 text-slate-600 dark:text-slate-300">
                  <p className="font-extrabold text-slate-900 dark:text-white">Panduan Langkah demi Langkah Mencetak:</p>
                  <ol className="list-decimal list-inside space-y-1">
                    <li>Nyalakan printer thermal (58mm/80mm) dan aktifkan Bluetooth/Wi-Fi.</li>
                    <li>Untuk cetak langsung dari Chrome Android/Desktop, pilih <strong>Bluetooth BLE</strong> lalu klik <strong>Hubungkan Printer Bluetooth</strong>.</li>
                    <li>Untuk iOS/Safari atau printer LAN/USB kantor, pilih <strong>Sistem / USB</strong> lalu tekan tombol <strong>Cetak / Cetak Ulang Struk</strong>.</li>
                  </ol>
                </div>

                {printStatusMsg && (
                  <div className="p-3 rounded-xl bg-blue-500/10 dark:bg-blue-950 text-xs font-semibold text-blue-700 dark:text-blue-300">
                    {printStatusMsg}
                  </div>
                )}
              </div>

              <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
                <div>
                  <h3 className="text-base font-extrabold mb-3">
                    Preview Struk ({lastReceiptPayload?.type === "purchase" ? "Bukti Pembelian" : "Struk Pelanggan"})
                  </h3>
                  {!lastReceiptPayload ? (
                    <p className="text-xs text-slate-400 py-10 text-center">Belum ada transaksi dipilih. Pilih transaksi dari History Penjualan atau Pembelian Barang untuk cetak ulang.</p>
                  ) : (
                    <pre id="thermal-print-area" className="p-4 rounded-xl bg-white/80 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 font-mono text-xs whitespace-pre-wrap leading-relaxed shadow-inner">
                      {formatReceiptForPrinter(lastReceiptPayload)}
                    </pre>
                  )}
                </div>

                {lastReceiptPayload && (
                  <button
                    onClick={async () => {
                      const rawText = formatReceiptForPrinter(lastReceiptPayload);
                      if (printerMode === "bluetooth" && printerEngine.btCharacteristic) {
                        try {
                          await printerEngine.printRawText(rawText);
                          setPrintStatusMsg("Berhasil mencetak ulang ke Bluetooth.");
                        } catch (e) {
                          setPrintStatusMsg("Gagal cetak Bluetooth: " + e.message);
                        }
                      } else {
                        window.print();
                        setPrintStatusMsg("Dialog cetak sistem dibuka.");
                      }
                    }}
                    className="mt-4 w-full py-3 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg transition-all hover:-translate-y-0.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Cetak / Cetak Ulang Struk</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MODAL PEMBAYARAN & SPLIT PAYMENT */}
      {showPayModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-enter">
          <div className="glass-panel bg-white/95 dark:bg-slate-900/95 w-full max-w-lg rounded-3xl border border-white/60 dark:border-slate-800 shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-extrabold">Pembayaran Tagihan</h3>
                <p className="text-xs text-slate-500">{targetPayOrder ? targetPayOrder.transactionCode : "Transaksi Baru"}</p>
              </div>
              <button onClick={() => setShowPayModal(false)} className="w-8 h-8 rounded-full glass-btn dark:bg-slate-800 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="my-4 p-4 rounded-2xl bg-gradient-to-r from-brand-500/12 to-indigo-500/12 dark:bg-brand-950/50 border border-brand-300/60 dark:border-brand-800 flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-brand-700 dark:text-brand-300">Total Harus Dibayar</span>
              <span className="text-2xl font-extrabold text-brand-700 dark:text-brand-300">{formatRupiah(activePayGrandTotal)}</span>
            </div>

            <div className="space-y-3">
              {paymentsList.map((pay, idx) => (
                <div key={idx} className="p-3.5 rounded-2xl bg-white/75 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={pay.method}
                      onChange={(e) => {
                        const copy = [...paymentsList];
                        copy[idx].method = e.target.value;
                        setPaymentsList(copy);
                      }}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold"
                    >
                      {settings.paymentMethods?.cash && <option value="cash">Cash (Tunai)</option>}
                      {settings.paymentMethods?.qris && <option value="qris">QRIS</option>}
                      {settings.paymentMethods?.transfer && <option value="transfer">Transfer Bank</option>}
                      {settings.paymentMethods?.card && <option value="card">Kartu Debit/Kredit</option>}
                    </select>

                    <input
                      type="number"
                      min="0"
                      value={pay.amount}
                      onChange={(e) => {
                        const copy = [...paymentsList];
                        copy[idx].amount = e.target.value;
                        setPaymentsList(copy);
                      }}
                      placeholder="Nominal Rp"
                      className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono font-bold text-right"
                    />

                    {paymentsList.length > 1 && (
                      <button
                        onClick={() => setPaymentsList(paymentsList.filter((_, i) => i !== idx))}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <p className="text-right text-[11px] font-bold text-brand-600">{formatRupiah(pay.amount)}</p>

                  {pay.method === "transfer" && (
                    <select
                      value={pay.bank}
                      onChange={(e) => {
                        const copy = [...paymentsList];
                        copy[idx].bank = e.target.value;
                        setPaymentsList(copy);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      {(settings.banks || []).map((b, bIdx) => <option key={bIdx} value={b}>{b}</option>)}
                    </select>
                  )}

                  {pay.method === "qris" && (
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center space-y-2">
                      <div className="w-28 h-28 mx-auto bg-slate-900 text-white rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-mono p-2">
                        <QrCode className="w-8 h-8 text-brand-400" />
                        <span>[QRIS {settings.businessName}]</span>
                      </div>
                      <label className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pay.qrisConfirmed}
                          onChange={(e) => {
                            const copy = [...paymentsList];
                            copy[idx].qrisConfirmed = e.target.checked;
                            setPaymentsList(copy);
                          }}
                        />
                        <span>Saya konfirmasi pembayaran QRIS sudah masuk</span>
                      </label>
                    </div>
                  )}
                </div>
              ))}

              <button
                type="button"
                onClick={() => setPaymentsList([...paymentsList, { method: "qris", amount: String(remainingDue), bank: settings.banks?.[0] || "", qrisConfirmed: false }])}
                className="w-full py-2 rounded-xl border border-dashed border-brand-400 text-brand-600 dark:text-brand-400 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-brand-500/10 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Metode (Split Payment)</span>
              </button>
            </div>

            <div className="mt-4 p-3.5 rounded-2xl bg-slate-100/80 dark:bg-slate-800 space-y-1 text-xs">
              <div className="flex justify-between">
                <span>Total Dibayar:</span>
                <span className="font-bold">{formatRupiah(totalEnteredPayment)}</span>
              </div>
              {remainingDue > 0 ? (
                <div className="flex justify-between text-rose-600 font-extrabold">
                  <span>Kurang Bayar:</span>
                  <span>{formatRupiah(remainingDue)}</span>
                </div>
              ) : (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 text-sm font-extrabold">
                  <span>Kembalian:</span>
                  <span>{formatRupiah(changeDue)}</span>
                </div>
              )}
            </div>

            <button
              disabled={isProcessingPay || remainingDue > 0}
              onClick={handleConfirmPayment}
              className="mt-4 w-full py-3.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isProcessingPay ? "Menyimpan..." : "Selesaikan Pembayaran"}</span>
            </button>
          </div>
        </div>
      )}

      {/* MODAL TUTUP SHIFT & REKONSILIASI */}
      {showCloseShiftModal && shiftReconciliation && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-enter">
          <div className="glass-panel bg-white/95 dark:bg-slate-900/95 w-full max-w-md rounded-3xl border border-white/60 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">Tutup Shift & Rekonsiliasi Kas</h3>
              <button onClick={() => setShowCloseShiftModal(false)} className="w-8 h-8 rounded-full glass-btn dark:bg-slate-800 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/80 dark:bg-slate-800 space-y-1.5 text-xs">
              <div className="flex justify-between"><span>Modal Awal Shift:</span><span className="font-bold">{formatRupiah(shiftReconciliation.openingCash)}</span></div>
              <div className="flex justify-between"><span>Omzet Tunai (Cash):</span><span className="font-bold">{formatRupiah(shiftReconciliation.cashTotal)}</span></div>
              <div className="flex justify-between"><span>Omzet QRIS:</span><span className="font-bold">{formatRupiah(shiftReconciliation.qrisTotal)}</span></div>
              <div className="flex justify-between"><span>Omzet Transfer Bank:</span><span className="font-bold">{formatRupiah(shiftReconciliation.transferTotal)}</span></div>
              {shiftReconciliation.cashPurchaseOut > 0 && (
                <div className="flex justify-between text-rose-600"><span>Pembelian Tunai Laci (-):</span><span className="font-bold">-{formatRupiah(shiftReconciliation.cashPurchaseOut)}</span></div>
              )}
              {shiftReconciliation.cashKasbonOut > 0 && (
                <div className="flex justify-between text-rose-600"><span>Kasbon Tunai Laci (-):</span><span className="font-bold">-{formatRupiah(shiftReconciliation.cashKasbonOut)}</span></div>
              )}
              <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 font-extrabold text-brand-600">
                <span>Total Seluruh Omzet:</span><span>{formatRupiah(shiftReconciliation.grandTotal)}</span>
              </div>
              <div className="flex justify-between font-extrabold text-slate-900 dark:text-white">
                <span>Uang Tunai Seharusnya (Laci):</span><span>{formatRupiah(shiftReconciliation.expectedCash)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase text-slate-500 mb-1">Uang Tunai Fisik Hasil Hitung (Rp)</label>
              <input
                type="number"
                value={physicalCashInput}
                onChange={(e) => setPhysicalCashInput(e.target.value)}
                placeholder="Masukkan total uang fisik di laci"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono font-bold text-sm"
              />
              {physicalCashInput !== "" && (
                <p className={`mt-1 text-xs font-extrabold ${shiftReconciliation.diffCash === 0 ? "text-emerald-600" : "text-rose-600"}`}>
                  Selisih Kas: {formatRupiah(shiftReconciliation.diffCash)}
                </p>
              )}
            </div>

            <input
              type="text"
              placeholder="Catatan tutup shift (opsional)..."
              value={closeShiftNotes}
              onChange={(e) => setCloseShiftNotes(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
            />

            <button
              disabled={shiftLoading}
              onClick={handleCloseShift}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 text-white font-bold text-xs shadow-lg transition"
            >
              {shiftLoading ? "Menutup Shift..." : "Konfirmasi Tutup Shift Permanen"}
            </button>
          </div>
        </div>
      )}

      {/* MODAL VOID TRANSAKSI */}
      {voidTargetOrder && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-enter">
          <div className="glass-panel bg-white/95 dark:bg-slate-900/95 w-full max-w-md rounded-3xl border border-white/60 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-lg font-extrabold text-rose-600 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5" />
              <span>Void Transaksi {voidTargetOrder.transactionCode}</span>
            </h3>
            <p className="text-xs text-slate-500">Nilai transaksi: <strong>{formatRupiah(voidTargetOrder.grandTotal)}</strong></p>
            <textarea
              rows="3"
              placeholder="Alasan void wajib diisi..."
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="w-full p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
            />
            {(voidTargetOrder.grandTotal > (settings.voidApprovalLimit || 0)) && currentUser.role !== "manager" && (
              <div>
                <label className="block text-xs font-bold text-amber-600 mb-1">
                  Melebihi batas {formatRupiah(settings.voidApprovalLimit)} — Masukkan PIN Manager:
                </label>
                <input
                  type="password"
                  value={managerOverridePin}
                  onChange={(e) => setManagerOverridePin(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-amber-300 text-sm font-mono"
                />
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={() => setVoidTargetOrder(null)} className="flex-1 py-2.5 rounded-xl glass-btn dark:bg-slate-800 text-xs font-bold">Batal</button>
              <button onClick={handleExecuteVoid} className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">Proses Void</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PENGAJUAN KOREKSI TRANSAKSI */}
      {correctionTargetOrder && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 animate-enter">
          <div className="glass-panel bg-white/95 dark:bg-slate-900/95 w-full max-w-md rounded-3xl border border-white/60 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-lg font-extrabold">Ajukan Koreksi {correctionTargetOrder.transactionCode}</h3>
            <p className="text-xs text-slate-500">Tanggal transaksi asli tetap dipertahankan. Koreksi akan diperiksa Manager.</p>
            <div>
              <label className="block text-xs font-bold mb-1">Metode Pembayaran Seharusnya</label>
              <select value={correctionNewMethod} onChange={(e) => setCorrectionNewMethod(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold">
                <option value="cash">Cash</option>
                <option value="qris">QRIS</option>
                <option value="transfer">Transfer Bank</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Nominal Seharusnya (Rp)</label>
              <input type="number" value={correctionNewAmount} onChange={(e) => setCorrectionNewAmount(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold" />
            </div>
            <textarea rows="2" placeholder="Alasan koreksi wajib diisi..." value={correctionReason} onChange={(e) => setCorrectionReason(e.target.value)} className="w-full p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs" />
            <div className="flex gap-2">
              <button onClick={() => setCorrectionTargetOrder(null)} className="flex-1 py-2.5 rounded-xl glass-btn dark:bg-slate-800 text-xs font-bold">Batal</button>
              <button onClick={handleRequestCorrection} className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 text-white text-xs font-bold">Kirim ke Manager</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
