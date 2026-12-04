import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Flame, ClipboardList, Printer, UserCheck, Volume2, VolumeX,
  Play, CheckCircle2, AlertTriangle, Bluetooth, LogIn, LogOut
} from 'lucide-react';
import { db, collection, doc, addDoc, updateDoc, serverTimestamp } from '../firebase';
import {
  SharedHeader, formatDateTime, getLocalTodayISO, writeAuditLog,
  printerEngine, sortMenusByOrder
} from '../helpers';

function buildKitchenTicketText(ticket) {
  const line = "================================";
  const itemsStr = (ticket.items || []).map(it => {
    let row = `[${it.qty}x] ${it.name}`;
    if (it.note) row += `\n   >> CATATAN: ${it.note}`;
    return row;
  }).join("\n");

  return [
    "*** TIKET DAPUR / KITCHEN ***",
    ticket.isAdditional ? ">>> PESANAN TAMBAHAN <<<" : "PESANAN BARU",
    line,
    `No Trx : ${ticket.transactionCode}`,
    `Meja   : ${ticket.orderType === 'dine_in' ? (ticket.tableName || '-') : 'TAKE AWAY'}`,
    `Pemesan: ${ticket.customerName || '-'}`,
    `Kasir  : ${ticket.cashierName}`,
    `Waktu  : ${formatDateTime(ticket.createdAt || ticket.clientCreatedAt)}`,
    line,
    itemsStr,
    ticket.generalNote ? `${line}\nCATATAN UMUM:\n${ticket.generalNote}` : null,
    line
  ].filter(Boolean).join("\n");
}

function playKitchenBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch (e) {}
}

export default function KitchenLog({
  currentUser, settings, menus, kitchenTickets, attendances = [], activeShift,
  darkMode, setDarkMode, isOnline, hasPendingSync,
  onRefreshData, onLockScreen, onLogout, showToast
}) {
  const [subTab, setSubTab] = useState("nota");
  const [soundEnabled, setSoundEnabled] = useState(settings.kitchenSoundEnabled !== false);
  const [filterStatus, setFilterStatus] = useState("active");
  const prevQueuedCountRef = useRef(0);

  // Printer Kitchen
  const [kitchenPrinterMode, setKitchenPrinterMode] = useState("browser");
  const [kitchenBtName, setKitchenBtName] = useState(printerEngine.btDevice?.name || "");
  const [selectedPrintTicket, setSelectedPrintTicket] = useState(null);
  const [kitchenPrintMsg, setKitchenPrintMsg] = useState("");

  // Absensi Staf Dapur
  const [attNote, setAttNote] = useState("");
  const [attLoading, setAttLoading] = useState(false);

  useEffect(() => {
    const queuedCount = kitchenTickets.filter(t => t.kitchenStatus === "queued").length;
    if (queuedCount > prevQueuedCountRef.current && soundEnabled) {
      playKitchenBeep();
    }
    prevQueuedCountRef.current = queuedCount;
  }, [kitchenTickets, soundEnabled]);

  const sortedActiveMenus = useMemo(
    () => sortMenusByOrder(menus).filter(m => m.active !== false),
    [menus]
  );

  const todayStr = getLocalTodayISO();
  const myTodayAttendances = useMemo(() => {
    return attendances.filter(a => {
      const bDate = a.businessDate || (a.clientCreatedAt ? a.clientCreatedAt.slice(0, 10) : "");
      return a.userId === currentUser.id && bDate === todayStr;
    });
  }, [attendances, currentUser.id, todayStr]);

  const lastMyAttendance = myTodayAttendances[0] || null;
  const isCheckedIn = lastMyAttendance?.type === "check_in";

  const handleKitchenAttendance = async (type) => {
    setAttLoading(true);
    try {
      const bDate = activeShift?.businessDate || getLocalTodayISO();
      await addDoc(collection(db, "attendances"), {
        userId: currentUser.id,
        userName: currentUser.name,
        userRole: currentUser.role,
        type, // check_in | check_out
        status: "Hadir",
        source: "kitchen_log",
        businessDate: bDate,
        recordedById: currentUser.id,
        recordedByName: currentUser.name,
        notes: attNote.trim(),
        createdAt: serverTimestamp(),
        clientCreatedAt: new Date().toISOString()
      });

      await writeAuditLog({
        user: currentUser,
        action: type === "check_in" ? "ATTENDANCE_CHECK_IN" : "ATTENDANCE_CHECK_OUT",
        target: currentUser.name,
        reason: `Absen ${type === "check_in" ? "Masuk" : "Pulang"} Dapur (${bDate})`
      });

      setAttNote("");
      showToast(
        type === "check_in"
          ? `Absen Masuk Dapur (${currentUser.name}) berhasil dicatat!`
          : `Absen Pulang Dapur (${currentUser.name}) berhasil dicatat!`,
        "success"
      );
    } catch (err) {
      showToast("Gagal mencatat absensi: " + err.message, "error");
    } finally {
      setAttLoading(false);
    }
  };

  const handleUpdateTicketStatus = async (ticket, nextStatus) => {
    try {
      const payload = { kitchenStatus: nextStatus };
      if (nextStatus === "cooking") payload.startedAt = serverTimestamp();
      if (nextStatus === "done") payload.doneAt = serverTimestamp();

      await updateDoc(doc(db, "kitchen_tickets", ticket.id), payload);
      showToast(
        nextStatus === "cooking"
          ? `Pesanan ${ticket.transactionCode} mulai diproses dapur.`
          : `Pesanan ${ticket.transactionCode} selesai!`,
        "success"
      );
    } catch (err) {
      showToast("Gagal memperbarui status dapur: " + err.message, "error");
    }
  };

  const handleToggleSoldOut = async (menu) => {
    try {
      const nextSoldOut = !menu.soldOut;
      await updateDoc(doc(db, "menus", menu.id), { soldOut: nextSoldOut });
      await writeAuditLog({
        user: currentUser,
        action: "TOGGLE_SOLD_OUT",
        target: `${menu.code} - ${menu.name}`,
        reason: nextSoldOut ? "Ditandai Sold Out oleh Kitchen" : "Tersedia kembali"
      });
      showToast(
        nextSoldOut
          ? `"${menu.name}" ditandai SOLD OUT (Kasir langsung terupdate).`
          : `"${menu.name}" tersedia kembali.`,
        "info"
      );
    } catch (err) {
      showToast("Gagal mengubah status menu: " + err.message, "error");
    }
  };

  const displayedTickets = useMemo(() => {
    return kitchenTickets.filter(t => {
      if (filterStatus === "active") return t.kitchenStatus === "queued" || t.kitchenStatus === "cooking";
      return t.kitchenStatus === "done";
    });
  }, [kitchenTickets, filterStatus]);

  const activeQueueCount = kitchenTickets.filter(t => t.kitchenStatus !== "done").length;

  const kitchenTabs = [
    { id: "nota", label: "Nota Pesanan (KDS)", Icon: Flame, badge: activeQueueCount },
    { id: "menu", label: "Menu & Sold Out", Icon: ClipboardList },
    { id: "absensi", label: "Absensi Dapur", Icon: UserCheck },
    { id: "cetak", label: "Cetak Tiket Kitchen", Icon: Printer }
  ];

  return (
    <div className="min-h-screen flex flex-col dark:bg-slate-950">
      <SharedHeader
        currentUser={currentUser} roleTitle="Log Kitchen (KDS)" activeShift={activeShift}
        darkMode={darkMode} setDarkMode={setDarkMode} isOnline={isOnline} hasPendingSync={hasPendingSync}
        onRefreshData={onRefreshData} onLockScreen={onLockScreen} onLogout={onLogout}
      />

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <aside className="w-full lg:w-64 glass-panel dark:bg-slate-900/75 dark:border-slate-800/80 border-b lg:border-b-0 lg:border-r p-2.5 lg:p-4 flex lg:flex-col justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
          <div className="flex lg:flex-col gap-1.5 min-w-max lg:min-w-0">
            {kitchenTabs.map(tab => {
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
                      isActive ? "bg-white text-brand-700" : "bg-amber-500 text-white"
                    }`}>
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-2 shrink-0 transition ${
              soundEnabled
                ? "bg-emerald-500/15 text-emerald-700 border-emerald-300/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                : "glass-btn text-slate-500 dark:bg-slate-800"
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{soundEnabled ? "Suara Aktif" : "Suara Mati"}</span>
          </button>
        </aside>

        <main className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-5">
          {subTab === "nota" && (
            <div className="space-y-4 animate-enter">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold">Antrean Pesanan Dapur Real-Time</h2>
                  <p className="text-xs text-slate-500">Status dapur terpisah dari status pembayaran kasir. Pesanan baru muncul otomatis.</p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setFilterStatus("active")}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                      filterStatus === "active"
                        ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow"
                        : "glass-btn dark:bg-slate-900"
                    }`}
                  >
                    Antrean Aktif ({activeQueueCount})
                  </button>
                  <button
                    onClick={() => setFilterStatus("done")}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                      filterStatus === "done"
                        ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow"
                        : "glass-btn dark:bg-slate-900"
                    }`}
                  >
                    Selesai ({kitchenTickets.filter(t => t.kitchenStatus === "done").length})
                  </button>
                </div>
              </div>

              {displayedTickets.length === 0 ? (
                <div className="p-12 text-center glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl text-sm text-slate-400">
                  Tidak ada tiket pesanan pada tab ini.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {displayedTickets.map(ticket => {
                    const isCooking = ticket.kitchenStatus === "cooking";
                    const isDone = ticket.kitchenStatus === "done";
                    return (
                      <div
                        key={ticket.id}
                        className={`rounded-2xl border-2 p-4 glass-card dark:bg-slate-900/80 shadow-sm flex flex-col justify-between ${
                          ticket.isAdditional
                            ? "border-amber-500"
                            : isCooking
                            ? "border-brand-500"
                            : isDone
                            ? "border-emerald-500/50 opacity-85"
                            : "border-white/70 dark:border-slate-800"
                        }`}
                      >
                        <div>
                          {ticket.isAdditional && (
                            <div className="mb-2.5 px-3 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-extrabold tracking-wide flex items-center justify-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>PESANAN TAMBAHAN</span>
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-brand-600 to-indigo-600 text-white text-xs font-extrabold">
                              {ticket.orderType === "dine_in" ? ticket.tableName : "TAKE AWAY"}
                            </span>
                            <span className="text-[11px] font-mono font-bold text-slate-500">{ticket.transactionCode}</span>
                          </div>

                          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                            <span>Kasir: {ticket.cashierName}</span>
                            <span>{formatDateTime(ticket.createdAt || ticket.clientCreatedAt)}</span>
                          </div>

                          <div className="mt-3 pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                            {(ticket.items || []).map((it, i) => (
                              <div key={i} className="p-2.5 rounded-xl bg-white/70 dark:bg-slate-800/70">
                                <div className="flex items-center gap-2 text-sm font-extrabold">
                                  <span className="px-2 py-0.5 rounded bg-brand-500/15 text-brand-700 dark:text-brand-300 text-xs">
                                    {it.qty}x
                                  </span>
                                  <span>{it.name}</span>
                                </div>
                                {it.note && (
                                  <p className="mt-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                                    Catatan: {it.note}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>

                          {ticket.generalNote && (
                            <div className="mt-3 p-2.5 rounded-xl bg-amber-500/10 border border-amber-300/70 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-300">
                              Catatan Umum: {ticket.generalNote}
                            </div>
                          )}
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-800 flex gap-2">
                          <button
                            onClick={() => { setSelectedPrintTicket(ticket); setSubTab("cetak"); }}
                            className="px-3 py-2.5 rounded-xl glass-btn dark:bg-slate-800 text-xs font-bold flex items-center justify-center"
                            title="Cetak Tiket Kitchen"
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          {ticket.kitchenStatus === "queued" && (
                            <button
                              onClick={() => handleUpdateTicketStatus(ticket, "cooking")}
                              className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white text-xs font-bold shadow flex items-center justify-center gap-1.5"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>Proses Pesanan</span>
                            </button>
                          )}

                          {ticket.kitchenStatus === "cooking" && (
                            <button
                              onClick={() => handleUpdateTicketStatus(ticket, "done")}
                              className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow flex items-center justify-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Selesaikan Pesanan</span>
                            </button>
                          )}

                          {ticket.kitchenStatus === "done" && (
                            <div className="flex-1 py-2 text-center text-xs font-extrabold text-emerald-600 flex items-center justify-center gap-1">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Selesai Dimasak</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {subTab === "menu" && (
            <div className="space-y-4 animate-enter">
              <div>
                <h2 className="text-lg font-extrabold">Ketersediaan Menu (Sold Out Real-Time)</h2>
                <p className="text-xs text-slate-500">Tandai menu habis di sini agar Kasir langsung tidak bisa memilih menu tersebut.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {sortedActiveMenus.map(m => (
                  <div key={m.id} className="p-4 rounded-2xl glass-card dark:bg-slate-900/75 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-mono font-bold text-brand-600">{m.code}</span>
                      <h4 className="font-bold text-sm">{m.name}</h4>
                      <p className="text-xs text-slate-400">{m.category}</p>
                    </div>
                    <button
                      onClick={() => handleToggleSoldOut(m)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition ${
                        m.soldOut
                          ? "bg-rose-600 text-white shadow"
                          : "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                      }`}
                    >
                      {m.soldOut ? "SOLD OUT" : "Tersedia"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === "absensi" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-enter">
              <div className="lg:col-span-5 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 space-y-4 h-fit">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold">Absensi Staf Kitchen</h3>
                    <p className="text-xs text-slate-500">{currentUser.name} • {todayStr}</p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-white/70 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-xs space-y-1">
                  <p className="text-slate-500">Status Kehadiran Hari Ini:</p>
                  <p className="text-sm font-extrabold text-emerald-600">
                    {lastMyAttendance
                      ? `${lastMyAttendance.type === "check_in" ? "Sudah Absen Masuk" : "Sudah Absen Pulang"} (${formatDateTime(lastMyAttendance.createdAt || lastMyAttendance.clientCreatedAt)})`
                      : "Belum ada catatan absensi hari ini"}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">Catatan Shift Dapur (Opsional)</label>
                  <input
                    type="text"
                    value={attNote}
                    onChange={(e) => setAttNote(e.target.value)}
                    placeholder="Contoh: Shift Pagi Kitchen"
                    className="w-full px-3.5 py-2.5 rounded-xl glass-input dark:bg-slate-800 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    disabled={attLoading || isCheckedIn}
                    onClick={() => handleKitchenAttendance("check_in")}
                    className="py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-xs shadow disabled:opacity-40 flex items-center justify-center gap-1.5"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Absen Masuk</span>
                  </button>
                  <button
                    disabled={attLoading || !isCheckedIn}
                    onClick={() => handleKitchenAttendance("check_out")}
                    className="py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 text-white font-bold text-xs shadow disabled:opacity-40 flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Absen Pulang</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl overflow-x-auto">
                <div className="p-4 border-b border-slate-200/70 dark:border-slate-800 font-extrabold text-sm">
                  Riwayat Absensi Anda Hari Ini ({todayStr})
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase font-bold">
                    <tr>
                      <th className="p-3">Waktu</th>
                      <th className="p-3">Jenis</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Catatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {myTodayAttendances.length === 0 ? (
                      <tr>
                        <td colSpan="4" className="p-8 text-center text-slate-400">Belum ada log absensi hari ini.</td>
                      </tr>
                    ) : myTodayAttendances.map(a => (
                      <tr key={a.id}>
                        <td className="p-3 font-mono">{formatDateTime(a.createdAt || a.clientCreatedAt)}</td>
                        <td className="p-3 font-bold">{a.type === "check_in" ? "Absen Masuk" : "Absen Pulang"}</td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 font-bold">{a.status || "Hadir"}</span>
                        </td>
                        <td className="p-3 text-slate-500">{a.notes || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subTab === "cetak" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-enter">
              <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 space-y-4 text-xs">
                <h3 className="text-base font-extrabold">Pengaturan Printer Kitchen</h3>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "browser", label: "Sistem / LAN OS" },
                    { id: "bluetooth", label: "Bluetooth BLE" },
                    { id: "lan", label: "LAN / Network" }
                  ].map(m => (
                    <button
                      key={m.id}
                      onClick={() => setKitchenPrinterMode(m.id)}
                      className={`py-2.5 rounded-xl font-bold border transition ${
                        kitchenPrinterMode === m.id
                          ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white border-brand-600 shadow"
                          : "glass-btn dark:bg-slate-800"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {kitchenPrinterMode === "bluetooth" && (
                  <div className="p-3.5 rounded-xl bg-brand-500/10 border border-brand-300/70 dark:border-brand-800 space-y-2">
                    <p>Status Bluetooth Kitchen: <strong>{kitchenBtName || "Belum terhubung"}</strong></p>
                    <button
                      onClick={async () => {
                        try {
                          const name = await printerEngine.connectBluetooth();
                          setKitchenBtName(name);
                          showToast(`Printer Kitchen terhubung: ${name}`, "success");
                        } catch (err) {
                          showToast(err.message, "error");
                        }
                      }}
                      className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold inline-flex items-center gap-1.5"
                    >
                      <Bluetooth className="w-3.5 h-3.5" />
                      <span>Hubungkan Printer Kitchen</span>
                    </button>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-white/70 dark:bg-slate-800/70 space-y-1 text-slate-600 dark:text-slate-300">
                  <p className="font-bold text-slate-900 dark:text-white">Panduan Cetak Tiket Dapur:</p>
                  <ol className="list-decimal list-inside space-y-1">
                    <li>Hubungkan printer khusus area Kitchen melalui Bluetooth atau driver LAN OS.</li>
                    <li>Pilih tiket pesanan pada tab Nota Pesanan lalu tekan ikon printer untuk mencetak ulang tanpa membuat pesanan ganda.</li>
                  </ol>
                </div>

                {kitchenPrintMsg && (
                  <div className="p-3 rounded-xl bg-blue-500/10 text-blue-700 dark:text-blue-300 font-semibold">
                    {kitchenPrintMsg}
                  </div>
                )}
              </div>

              <div className="glass-panel dark:bg-slate-900/75 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
                <div>
                  <h3 className="text-base font-extrabold mb-3">Preview Tiket Kitchen</h3>
                  {!selectedPrintTicket ? (
                    <p className="text-xs text-slate-400 py-10 text-center">Pilih tombol printer pada kartu tiket pesanan untuk melihat preview.</p>
                  ) : (
                    <pre id="thermal-print-area" className="p-4 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs whitespace-pre-wrap">
                      {buildKitchenTicketText(selectedPrintTicket)}
                    </pre>
                  )}
                </div>
                {selectedPrintTicket && (
                  <button
                    onClick={async () => {
                      if (kitchenPrinterMode === "bluetooth" && printerEngine.btCharacteristic) {
                        try {
                          await printerEngine.printRawText(buildKitchenTicketText(selectedPrintTicket));
                          setKitchenPrintMsg("Tiket Kitchen tercetak via Bluetooth.");
                        } catch (err) {
                          setKitchenPrintMsg("Gagal cetak Bluetooth: " + err.message);
                        }
                      } else {
                        window.print();
                        setKitchenPrintMsg("Dialog cetak sistem dibuka.");
                      }
                    }}
                    className="mt-4 w-full py-3 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 text-white font-bold text-xs shadow flex items-center justify-center gap-2"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Cetak / Cetak Ulang Tiket Kitchen</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
