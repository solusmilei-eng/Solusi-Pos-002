import React, { useState, useEffect, useMemo } from 'react';
import {
  CreditCard, BarChart3, ChefHat, ShieldCheck, MonitorSmartphone,
  Zap, Sun, Moon, Lock, ArrowRight, Delete, CheckCircle2, WifiOff
} from 'lucide-react';
import { db, doc, updateDoc } from '../firebase';
import { SolusiLogo, writeAuditLog } from '../helpers';

export default function LandingPage({
  users,
  onLoginSuccess,
  darkMode,
  setDarkMode,
  isOnline,
  hasPendingSync
}) {
  const [selectedRole, setSelectedRole] = useState("kasir");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);

  const roleUsers = useMemo(
    () => users.filter(u => u.role === selectedRole && u.active !== false),
    [users, selectedRole]
  );

  useEffect(() => {
    if (roleUsers.length > 0) {
      if (!roleUsers.some(u => u.id === selectedUserId)) {
        setSelectedUserId(roleUsers[0].id);
      }
    } else {
      setSelectedUserId("");
    }
  }, [roleUsers, selectedUserId]);

  const handleSelectRole = (role) => {
    setSelectedRole(role);
    setPinInput("");
    setErrorMsg("");
  };

  const handlePinDigit = (d) => {
    if (pinInput.length < 6) {
      setPinInput(prev => prev + d);
      setErrorMsg("");
    }
  };

  const handleSubmitLogin = async (e) => {
    if (e) e.preventDefault();
    if (!selectedUserId || !pinInput) {
      setErrorMsg("Pilih akun dan masukkan PIN terlebih dahulu.");
      return;
    }
    const targetUser = users.find(u => u.id === selectedUserId);
    if (!targetUser) {
      setErrorMsg("Akun tidak ditemukan.");
      return;
    }
    if (targetUser.locked) {
      setErrorMsg("Akun terkunci karena 5x salah PIN. Hubungi Manager untuk membuka kunci.");
      return;
    }

    setLoading(true);
    try {
      const userRef = doc(db, "users", targetUser.id);
      if (targetUser.pin === pinInput) {
        if ((targetUser.failedAttempts || 0) > 0) {
          await updateDoc(userRef, { failedAttempts: 0 });
        }
        await writeAuditLog({
          user: targetUser,
          action: "LOGIN_LOG",
          target: `Log ${selectedRole.toUpperCase()}`,
          reason: "Login berhasil"
        });
        onLoginSuccess(targetUser);
      } else {
        const nextAttempts = (targetUser.failedAttempts || 0) + 1;
        const shouldLock = nextAttempts >= 5;
        await updateDoc(userRef, { failedAttempts: nextAttempts, locked: shouldLock });
        if (shouldLock) {
          await writeAuditLog({
            user: targetUser,
            action: "ACCOUNT_LOCKED",
            target: targetUser.name,
            reason: "Salah PIN 5 kali berturut-turut"
          });
          setErrorMsg("PIN salah 5 kali. Akun dikunci sementara! Hubungi Manager.");
        } else {
          setErrorMsg(`PIN tidak sesuai. Sisa percobaan: ${5 - nextAttempts} kali.`);
        }
        setPinInput("");
      }
    } catch (err) {
      setErrorMsg("Gagal memverifikasi akses. Periksa koneksi internet.");
    } finally {
      setLoading(false);
    }
  };

  const roleTabs = [
    { id: "kasir", label: "Kasir", Icon: CreditCard },
    { id: "manager", label: "Manager", Icon: BarChart3 },
    { id: "kitchen", label: "Kitchen", Icon: ChefHat }
  ];

  const brandHighlights = [
    {
      Icon: Zap,
      title: "Real-Time KDS",
      desc: "Sinkronisasi Kasir & Dapur instan"
    },
    {
      Icon: MonitorSmartphone,
      title: "Multi-Perangkat",
      desc: "Responsif di Tablet, PC & HP"
    },
    {
      Icon: ShieldCheck,
      title: "Akses Aman",
      desc: "Otorisasi PIN & Audit Trail"
    }
  ];

  const activeUserObj = roleUsers.find(u => u.id === selectedUserId);

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-slate-100 dark:bg-slate-950 overflow-x-hidden">
      {/* PANEL KIRI: Royal Blue Hero dengan Sentuhan Frosted Glass */}
      <section className="relative lg:col-span-6 bg-gradient-to-br from-[#1d4ed8] via-[#1e40af] to-[#172554] text-white p-6 sm:p-10 lg:p-14 flex flex-col justify-between overflow-hidden">
        {/* Ambient Glowing Orbs untuk kedalaman efek kaca */}
        <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-sky-400/25 blur-3xl" />
        <div className="pointer-events-none absolute bottom-10 -right-20 w-96 h-96 rounded-full bg-indigo-400/25 blur-3xl" />
        <div
          className="pointer-events-none absolute inset-0 opacity-15"
          style={{
            backgroundImage: "radial-gradient(rgba(255,255,255,0.45) 1px, transparent 1px)",
            backgroundSize: "22px 22px"
          }}
        />

        {/* Baris Atas: Brand Badge */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/20 backdrop-blur-md text-xs font-semibold tracking-wide">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>SISTEM OPERASIONAL OUTLET</span>
          </div>
          <span className="text-xs font-mono text-blue-200/80 hidden sm:inline">v2.6 • Cloud POS</span>
        </div>

        {/* Bagian Tengah: Logo Kaca Besar & Judul */}
        <div className="relative z-10 my-10 lg:my-auto text-center max-w-md mx-auto animate-enter">
          <div className="mx-auto w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-white/15 border border-white/30 backdrop-blur-xl shadow-2xl shadow-blue-950/50 flex items-center justify-center mb-6">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white text-brand-700 flex items-center justify-center shadow-inner font-black text-3xl sm:text-4xl tracking-tighter">
              S<span className="text-sky-500">.</span>
            </div>
          </div>

          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Solusi<span className="text-sky-300">.id</span> POS
          </h1>
          <p className="mt-3 text-sm sm:text-base text-blue-100/90 leading-relaxed">
            Platform kasir, manajemen dapur, dan kontrol keuangan outlet terintegrasi secara <span className="font-semibold text-white">real-time</span> dalam satu portal.
          </p>
        </div>

        {/* Bagian Bawah: 3 Kartu Pilar Glassmorphism */}
        <div className="relative z-10 grid grid-cols-3 gap-2.5 sm:gap-4 pt-4">
          {brandHighlights.map((item, idx) => {
            const IconComp = item.Icon;
            return (
              <div
                key={idx}
                className="p-3 sm:p-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/20 backdrop-blur-md transition text-center flex flex-col items-center"
              >
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center mb-2 text-sky-200">
                  <IconComp className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <p className="text-xs sm:text-sm font-bold text-white leading-tight">{item.title}</p>
                <p className="hidden sm:block text-[11px] text-blue-100/80 mt-1 leading-snug">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* PANEL KANAN: Area Login Off-White / Dark dengan Floating Glass Card */}
      <section className="relative lg:col-span-6 flex flex-col justify-between p-5 sm:p-8 lg:p-12 bg-gradient-to-br from-slate-50 via-blue-50/40 to-slate-100 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
        {/* Decorative soft blobs untuk efek kaca panel kanan */}
        <div className="pointer-events-none absolute top-16 right-12 w-64 h-64 rounded-full bg-brand-400/15 dark:bg-brand-600/10 blur-3xl" />
        <div className="pointer-events-none absolute bottom-16 left-10 w-64 h-64 rounded-full bg-sky-400/15 dark:bg-indigo-600/10 blur-3xl" />

        {/* Top Bar: Logo Ringkas + Status Koneksi + Dark Mode */}
        <div className="relative z-10 flex items-center justify-between gap-3">
          <SolusiLogo size="md" />

          <div className="flex items-center gap-2">
            <div
              className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 backdrop-blur-md border ${
                isOnline
                  ? "bg-emerald-500/10 text-emerald-700 border-emerald-300/60 dark:text-emerald-300 dark:border-emerald-800"
                  : "bg-amber-500/10 text-amber-700 border-amber-300/60 dark:text-amber-300 dark:border-amber-800"
              }`}
            >
              {isOnline ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-500" />
              )}
              <span>{isOnline ? (hasPendingSync ? "Sinkronisasi..." : "Cloud Aktif") : "Mode Offline"}</span>
            </div>

            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              className="p-2.5 rounded-xl bg-white/75 dark:bg-slate-800/75 border border-white/80 dark:border-slate-700/80 backdrop-blur-md text-slate-700 dark:text-slate-200 hover:border-brand-500 transition shadow-sm"
              title="Ubah Tema Tampilan"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Kartu Login Utama (Floating Glass Card) */}
        <div className="relative z-10 w-full max-w-md mx-auto my-6 sm:my-auto animate-enter">
          <div className="rounded-3xl bg-white/75 dark:bg-slate-900/75 backdrop-blur-xl border border-white/90 dark:border-slate-800/90 shadow-2xl shadow-slate-900/10 dark:shadow-black/40 p-6 sm:p-8">
            <div className="text-center mb-6">
              <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Selamat Datang Kembali
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                Pilih area kerja dan masukkan PIN akses Anda
              </p>
            </div>

            {/* Segmented Pill Selector: Kasir / Manager / Kitchen */}
            <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80 backdrop-blur-md mb-5">
              {roleTabs.map((tab) => {
                const IconComp = tab.Icon;
                const active = selectedRole === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectRole(tab.id)}
                    className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all ${
                      active
                        ? "bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-md shadow-brand-600/25"
                        : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <IconComp className="w-4 h-4 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmitLogin} className="space-y-4">
              {/* Pilihan Akun */}
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                  Akun Pengguna ({selectedRole.toUpperCase()})
                </label>
                <select
                  value={selectedUserId}
                  onChange={(e) => { setSelectedUserId(e.target.value); setErrorMsg(""); }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-200/90 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500 backdrop-blur-sm"
                >
                  {roleUsers.length === 0 ? (
                    <option value="">Tidak ada akun aktif pada peran ini</option>
                  ) : (
                    roleUsers.map(u => (
                      <option key={u.id} value={u.id}>
                        {u.name} {u.locked ? "(TERKUNCI)" : ""}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Input PIN */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5 text-brand-600" />
                    <span>PIN Keamanan (4–6 Digit)</span>
                  </label>
                  {activeUserObj?.locked && (
                    <span className="text-[11px] font-bold text-rose-600">Akun Terkunci</span>
                  )}
                </div>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinInput}
                  onChange={(e) => { setPinInput(e.target.value.replace(/\D/g, '')); setErrorMsg(""); }}
                  placeholder="••••"
                  autoFocus
                  className="w-full text-center tracking-[0.55em] text-2xl font-mono font-extrabold py-3 rounded-xl bg-white/85 dark:bg-slate-800/85 border border-slate-200/90 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500 shadow-inner"
                />
              </div>

              {/* Keypad Angka Glassy */}
              <div className="grid grid-cols-3 gap-2 pt-0.5">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "DEL"].map((k) => (
                  <button
                    type="button"
                    key={k}
                    onClick={() => {
                      if (k === "C") { setPinInput(""); setErrorMsg(""); }
                      else if (k === "DEL") setPinInput(p => p.slice(0, -1));
                      else handlePinDigit(k);
                    }}
                    className={`py-2.5 rounded-xl font-bold text-sm sm:text-base border backdrop-blur-sm active:scale-95 transition flex items-center justify-center ${
                      k === "C"
                        ? "bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 border-rose-200/70 dark:border-rose-900/60"
                        : "bg-white/70 hover:bg-brand-500/10 dark:bg-slate-800/70 dark:hover:bg-slate-700/80 text-slate-800 dark:text-slate-100 border-slate-200/80 dark:border-slate-700/80"
                    }`}
                  >
                    {k === "DEL" ? <Delete className="w-4 h-4" /> : k}
                  </button>
                ))}
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-300/80 dark:border-rose-800 text-xs font-semibold text-rose-600 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || roleUsers.length === 0}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#1d4ed8] to-[#2563eb] hover:from-[#1e40af] hover:to-[#1d4ed8] disabled:opacity-50 text-white font-bold text-sm shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 transition"
              >
                <span>{loading ? "Memverifikasi Akses..." : `Masuk ke Log ${selectedRole.charAt(0).toUpperCase() + selectedRole.slice(1)}`}</span>
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          </div>
        </div>

        {/* Footer */}
        <footer className="relative z-10 text-center text-xs text-slate-400 dark:text-slate-500">
          Solusi.id POS FnB • Sinkronisasi Real-Time Multi-Perangkat
        </footer>
      </section>
    </div>
  );
}
