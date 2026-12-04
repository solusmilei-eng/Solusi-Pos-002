import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  auth, db, signInAnonymously, onAuthStateChanged,
  doc, getDoc, setDoc, collection, getDocs,
  onSnapshot, query, orderBy, limit
} from './firebase';
import {
  SolusiLogo, DEFAULT_SETTINGS, DEFAULT_USERS, DEFAULT_CATEGORIES,
  DEFAULT_TABLES, DEFAULT_MENUS, writeAuditLog
} from './helpers';
import LandingPage from './components/LandingPage';
import CashierLog from './components/CashierLog';
import ManagerLog from './components/ManagerLog';
import KitchenLog from './components/KitchenLog';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [hasPendingSync, setHasPendingSync] = useState(false);

  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("solusi_dark") === "true");
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    localStorage.setItem("solusi_dark", String(darkMode));
  }, [darkMode]);

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [users, setUsers] = useState(DEFAULT_USERS);
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [tables, setTables] = useState(DEFAULT_TABLES);
  const [menus, setMenus] = useState(DEFAULT_MENUS);
  const [shifts, setShifts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [kitchenTickets, setKitchenTickets] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [correctionRequests, setCorrectionRequests] = useState([]);
  const [archivedOrders, setArchivedOrders] = useState([]);

  // State Real-Time Baru: Absensi, Token Kasbon 4-Digit & Data Kasbon Karyawan
  const [attendances, setAttendances] = useState([]);
  const [kasbonTokens, setKasbonTokens] = useState([]);
  const [kasbons, setKasbons] = useState([]);

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = sessionStorage.getItem("solusi_active_user");
      return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });

  const handleLoginSuccess = (userObj) => {
    setCurrentUser(userObj);
    sessionStorage.setItem("solusi_active_user", JSON.stringify(userObj));
  };

  const handleLockScreen = () => {
    setCurrentUser(null);
    sessionStorage.removeItem("solusi_active_user");
  };

  const handleLogout = async () => {
    if (currentUser) {
      await writeAuditLog({ user: currentUser, action: "LOGOUT", target: currentUser.name, reason: "Logout manual" });
    }
    setCurrentUser(null);
    sessionStorage.removeItem("solusi_active_user");
  };

  const [toast, setToast] = useState(null);
  const showToast = useCallback((message, type = "info") => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => {
      setToast(prev => (prev && Date.now() - prev.id >= 3800 ? null : prev));
    }, 4000);
  }, []);

  useEffect(() => {
    signInAnonymously(auth).catch(err => console.error("Auth anonim gagal:", err));

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) return;
      try {
        const setRef = doc(db, "config", "settings");
        if (!(await getDoc(setRef)).exists()) await setDoc(setRef, DEFAULT_SETTINGS);

        const catRef = doc(db, "config", "categories");
        if (!(await getDoc(catRef)).exists()) await setDoc(catRef, { list: DEFAULT_CATEGORIES });

        const tblRef = doc(db, "config", "tables");
        if (!(await getDoc(tblRef)).exists()) await setDoc(tblRef, { list: DEFAULT_TABLES });

        const usersSnap = await getDocs(collection(db, "users"));
        if (usersSnap.empty) {
          for (const u of DEFAULT_USERS) await setDoc(doc(db, "users", u.id), u);
        }

        const menusSnap = await getDocs(collection(db, "menus"));
        if (menusSnap.empty) {
          for (const m of DEFAULT_MENUS) await setDoc(doc(db, "menus", m.id), m);
        }
      } catch (e) {
        console.warn("Seed check dilewati:", e);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubAuth();
  }, []);

  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => {
    if (!authReady) return;
    const unsubs = [
      onSnapshot(doc(db, "config", "settings"), (s) => { if (s.exists()) setSettings({ ...DEFAULT_SETTINGS, ...s.data() }); }),
      onSnapshot(doc(db, "config", "categories"), (s) => { if (s.exists() && s.data().list) setCategories(s.data().list); }),
      onSnapshot(doc(db, "config", "tables"), (s) => { if (s.exists() && s.data().list) setTables(s.data().list); }),
      onSnapshot(collection(db, "users"), (s) => { if (!s.empty) setUsers(s.docs.map(d => ({ id: d.id, ...d.data() }))); }),
      onSnapshot(collection(db, "menus"), (s) => { if (!s.empty) setMenus(s.docs.map(d => ({ id: d.id, ...d.data() }))); }),
      onSnapshot(query(collection(db, "shifts"), orderBy("openedAt", "desc"), limit(30)), (s) => {
        setShifts(s.docs.map(d => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(query(collection(db, "orders"), orderBy("clientCreatedAt", "desc"), limit(300)), { includeMetadataChanges: true }, (s) => {
        setHasPendingSync(s.metadata.hasPendingWrites);
        setOrders(s.docs.map(d => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(query(collection(db, "purchases"), orderBy("clientCreatedAt", "desc"), limit(200)), (s) => {
        setPurchases(s.docs.map(d => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(query(collection(db, "kitchen_tickets"), orderBy("clientCreatedAt", "asc"), limit(150)), (s) => {
        setKitchenTickets(s.docs.map(d => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(query(collection(db, "audit_logs"), orderBy("clientTime", "desc"), limit(100)), (s) => {
        setAuditLogs(s.docs.map(d => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(collection(db, "correction_requests"), (s) => {
        setCorrectionRequests(s.docs.map(d => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(collection(db, "archived_orders"), (s) => {
        setArchivedOrders(s.docs.map(d => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(query(collection(db, "attendances"), orderBy("clientCreatedAt", "desc"), limit(300)), (s) => {
        setAttendances(s.docs.map(d => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(query(collection(db, "kasbon_tokens"), orderBy("createdAtMs", "desc"), limit(50)), (s) => {
        setKasbonTokens(s.docs.map(d => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(query(collection(db, "kasbons"), orderBy("clientCreatedAt", "desc"), limit(300)), (s) => {
        setKasbons(s.docs.map(d => ({ id: d.id, ...d.data() })));
      })
    ];
    return () => unsubs.forEach(u => u());
  }, [authReady, refreshTick]);

  const activeShift = useMemo(() => shifts.find(s => s.status === "open") || null, [shifts]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 gap-4">
        <SolusiLogo size="lg" />
        <div className="w-8 h-8 border-4 border-brand-200 border-t-brand-600 rounded-full animate-spin"></div>
        <p className="text-xs font-semibold text-slate-500">Menghubungkan ke Cloud Firebase Solusi.id...</p>
      </div>
    );
  }

  return (
    <>
      {toast && (
        <div className="fixed bottom-4 right-4 z-[60] max-w-sm animate-enter">
          <div className={`px-4 py-3 rounded-2xl shadow-xl border text-xs font-bold flex items-center gap-2.5 ${
            toast.type === "error"
              ? "bg-red-600 text-white border-red-500"
              : toast.type === "success"
              ? "bg-emerald-600 text-white border-emerald-500"
              : "bg-slate-900 text-white border-slate-700"
          }`}>
            <span>{toast.type === "error" ? "⚠️" : toast.type === "success" ? "✅" : "ℹ️"}</span>
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {!currentUser ? (
        <LandingPage
          users={users}
          onLoginSuccess={handleLoginSuccess}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          isOnline={isOnline}
          hasPendingSync={hasPendingSync}
        />
      ) : currentUser.role === "kasir" ? (
        <CashierLog
          currentUser={currentUser} users={users} settings={settings}
          menus={menus} categories={categories} tables={tables}
          orders={orders} purchases={purchases} activeShift={activeShift}
          attendances={attendances} kasbonTokens={kasbonTokens} kasbons={kasbons}
          darkMode={darkMode} setDarkMode={setDarkMode}
          isOnline={isOnline} hasPendingSync={hasPendingSync}
          onRefreshData={() => { setRefreshTick(t => t + 1); showToast("Data disegarkan dari cloud.", "info"); }}
          onLockScreen={handleLockScreen} onLogout={handleLogout} showToast={showToast}
        />
      ) : currentUser.role === "manager" ? (
        <ManagerLog
          currentUser={currentUser} users={users} settings={settings}
          menus={menus} categories={categories} tables={tables}
          orders={orders} purchases={purchases} shifts={shifts}
          kitchenTickets={kitchenTickets} auditLogs={auditLogs}
          correctionRequests={correctionRequests} archivedOrders={archivedOrders}
          attendances={attendances} kasbonTokens={kasbonTokens} kasbons={kasbons}
          activeShift={activeShift} darkMode={darkMode} setDarkMode={setDarkMode}
          isOnline={isOnline} hasPendingSync={hasPendingSync}
          onRefreshData={() => { setRefreshTick(t => t + 1); showToast("Data disegarkan dari cloud.", "info"); }}
          onLockScreen={handleLockScreen} onLogout={handleLogout} showToast={showToast}
        />
      ) : (
        <KitchenLog
          currentUser={currentUser} users={users} settings={settings} menus={menus}
          kitchenTickets={kitchenTickets} activeShift={activeShift}
          attendances={attendances}
          darkMode={darkMode} setDarkMode={setDarkMode}
          isOnline={isOnline} hasPendingSync={hasPendingSync}
          onRefreshData={() => { setRefreshTick(t => t + 1); showToast("Data dapur disegarkan.", "info"); }}
          onLockScreen={handleLockScreen} onLogout={handleLogout} showToast={showToast}
        />
      )}
    </>
  );
}
