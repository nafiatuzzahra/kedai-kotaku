import { useCallback, useEffect, useMemo, useState } from "react";

const tabs = ["Pesanan", "Laporan", "Menu", "Pengaturan"];
const developerTabs = ["Akun & Akses", "Laporan", "Menu", "Pengaturan"];
const tabsForRole = (role) => role === "developer"
  ? developerTabs
  : role === "owner"
    ? tabs
    : ["Pesanan"];
const formatRupiah = (value) => `Rp ${Number(value).toLocaleString("id-ID")}`;

function currentJakartaMonth() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year").value;
  const month = parts.find((part) => part.type === "month").value;
  return `${year}-${month}`;
}

function formatReportDate(value) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value));
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function excelColumn(index) {
  let column = "";
  let value = index + 1;
  while (value > 0) {
    const remainder = (value - 1) % 26;
    column = String.fromCharCode(65 + remainder) + column;
    value = Math.floor((value - 1) / 26);
  }
  return column;
}

async function createReportWorkbook(report) {
  const { strToU8, zipSync } = await import("fflate");
  const rows = [
    ["Laporan Bulanan Kedai KotaKu"],
    ["Bulan", report.month],
    [],
    ["Pesanan terbayar", report.orderCount, "Total penjualan", report.salesTotal, "Total fee", report.platformFeeTotal],
    [],
    ["Tanggal", "No. pesanan", "Layanan", "Status", "Total", "Fee"],
    ...report.orders.map((order) => [
      formatReportDate(order.createdAt),
      order.orderNumber,
      order.serviceMode,
      order.status,
      order.total,
      order.platformFee,
    ]),
  ];
  const sheetRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      if (value === undefined || value === null || value === "") return "";
      const cellRef = `${excelColumn(columnIndex)}${rowIndex + 1}`;
      if (typeof value === "number") return `<c r="${cellRef}"><v>${value}</v></c>`;
      return `<c r="${cellRef}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    }).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");
  const files = {
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '</Types>',
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '</Relationships>',
    ),
    "xl/workbook.xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheets><sheet name="Laporan" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '</Relationships>',
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
      + sheetRows
      + '</sheetData></worksheet>',
    ),
  };
  return zipSync(files);
}

function downloadReportFile(content, type, filename) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...options.headers },
  });
  const text = await response.text();
  if (!text.trim()) {
    const error = new Error(`Server mengirim respons kosong (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    const error = new Error(`Server mengirim respons non-JSON (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }
  if (!response.ok) {
    const error = new Error(result.error || "Permintaan gagal.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function Admin() {
  const [activeTab, setActiveTab] = useState("Pesanan");
  const [orders, setOrders] = useState([]);
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [identity, setIdentity] = useState(null);
  const [loginRole, setLoginRole] = useState("");
  const [operatorConfigured, setOperatorConfigured] = useState(false);
  const [ownerConfigured, setOwnerConfigured] = useState(false);
  const [ownerUsername, setOwnerUsername] = useState("");
  const [menu, setMenu] = useState([]);
  const [store, setStore] = useState(null);
  const [telegram, setTelegram] = useState(null);
  const [summary, setSummary] = useState(null);
  const [reportMonth, setReportMonth] = useState(currentJakartaMonth);
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);

  const visibleOrders = useMemo(() => {
    const searchTerm = orderSearch.trim().toLocaleLowerCase("id-ID");
    return orders
      .filter((order) => orderStatusFilter === "all" || order.status === orderStatusFilter)
      .filter((order) => !searchTerm || [
        order.orderNumber,
        order.customerName,
        order.customerPhone,
      ].some((value) => String(value).toLocaleLowerCase("id-ID").includes(searchTerm)))
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  }, [orders, orderSearch, orderStatusFilter]);
  const availableTabs = tabsForRole(identity?.role);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const nextIdentity = await api("/api/admin/session");
      let nextOrders = [];
      let nextMenu = [];
      let nextStore = null;
      let nextSummary = null;
      let nextTelegram = null;
      if (nextIdentity.role === "developer") {
        [nextMenu, nextStore, nextSummary, nextTelegram] = await Promise.all([
          api("/api/admin/menu"),
          api("/api/admin/settings"),
          api("/api/admin/summary/today"),
          api("/api/admin/telegram/roles"),
        ]);
      } else if (nextIdentity.role === "owner") {
        [nextOrders, nextMenu, nextStore, nextSummary] = await Promise.all([
          api("/api/admin/orders"),
          api("/api/admin/menu"),
          api("/api/admin/settings"),
          api("/api/admin/summary/today"),
        ]);
      } else {
        nextOrders = await api("/api/admin/orders");
      }
      setIdentity(nextIdentity);
      setActiveTab((currentTab) => {
        const roleTabs = tabsForRole(nextIdentity.role);
        return roleTabs.includes(currentTab) ? currentTab : roleTabs[0];
      });
      setOperatorConfigured(nextIdentity.operatorConfigured);
      setOwnerConfigured(nextIdentity.ownerConfigured || false);
      setOwnerUsername(nextIdentity.ownerUsername || "");
      setOrders(nextOrders);
      setMenu(nextMenu);
      setStore(nextStore);
      setSummary(nextSummary);
      setTelegram(nextTelegram);
      setReport(null);
      setAuthRequired(false);
      return true;
    } catch (loadError) {
      if (loadError.status === 401) {
        setAuthRequired(true);
        setError("");
        return false;
      }
      if (loadError.status === 503 && loadError.message.includes("Login admin")) {
        setAuthRequired(true);
      }
      setError(loadError.message);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(loadData);
  }, [loadData]);

  async function login(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setLoggingIn(true);
    const formData = new FormData(event.currentTarget);
    try {
      await api("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({
          username: formData.get("username"),
          password: formData.get("password"),
          expectedRole: loginRole || undefined,
        }),
      });
      if (await loadData()) setNotice("Login berhasil.");
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setLoggingIn(false);
    }
  }

  async function logout() {
    setError("");
    setNotice("");
    try {
      await api("/api/admin/logout", { method: "POST", body: "{}" });
      setAuthRequired(true);
      setIdentity(null);
      setOrders([]);
      setMenu([]);
      setStore(null);
      setSummary(null);
      setTelegram(null);
      setReport(null);
      setOperatorConfigured(false);
      setOwnerConfigured(false);
      setOwnerUsername("");
      setLoginRole("");
      setNotice("Berhasil keluar dari dashboard.");
    } catch (logoutError) {
      setError(logoutError.message);
    }
  }

  async function switchToOwnerLogin() {
    setError("");
    setNotice("");
    try {
      await api("/api/admin/logout", { method: "POST", body: "{}" });
      setIdentity(null);
      setOrders([]);
      setMenu([]);
      setStore(null);
      setSummary(null);
      setTelegram(null);
      setReport(null);
      setOperatorConfigured(false);
      setLoginRole("owner");
      setAuthRequired(true);
      setNotice("Silakan masuk dengan akun Owner.");
    } catch (logoutError) {
      setError(logoutError.message);
    }
  }

  async function changeOwnPassword(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await api("/api/admin/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: formData.get("currentPassword"),
          newPassword: formData.get("newPassword"),
        }),
      });
      form.reset();
      setNotice(`Kata sandi ${identity.role === "developer" ? "Developer" : "Owner"} berhasil diubah.`);
      setError("");
    } catch (passwordError) {
      setError(passwordError.message);
    }
  }

  async function saveOwnerAccount(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const result = await api("/api/admin/owner/account", {
        method: "PUT",
        body: JSON.stringify({
          username: formData.get("ownerUsername"),
          newPassword: formData.get("ownerPassword"),
        }),
      });
      setOwnerUsername(result.username);
      setOwnerConfigured(true);
      form.reset();
      setNotice("Akun Owner berhasil disimpan. Gunakan username dan password baru untuk login Owner.");
    } catch (accountError) {
      setError(accountError.message);
    }
  }

  async function saveOperatorPassword(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await api("/api/admin/operator/password", {
        method: "PUT",
        body: JSON.stringify({ newPassword: formData.get("newPassword") }),
      });
      form.reset();
      setOperatorConfigured(true);
      setNotice("Password akun Operasional berhasil disimpan.");
      setError("");
    } catch (passwordError) {
      setError(passwordError.message);
    }
  }

  async function changeStatus(order, status) {
    setNotice("");
    setError("");
    try {
      const result = await api(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      setNotice(result.notificationWarning
        ? `Status ${order.orderNumber} diperbarui menjadi ${status}, tetapi notifikasi Telegram ke admin gagal.`
        : `Status ${order.orderNumber} diperbarui menjadi ${status}.`);
      await loadData();
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  async function saveMenu(item, formData) {
    setError("");
    setNotice("");
    const prices = Object.fromEntries(item.variants.map((variant) => [
      variant.id,
      Number(formData.get(`price-${variant.id}`)),
    ]));
    try {
      await api(`/api/admin/menu/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ available: formData.get("available") === "on", prices }),
      });
      setNotice(`Menu ${item.name} berhasil disimpan.`);
      await loadData();
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  async function saveStore(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    const formData = new FormData(event.currentTarget);
    try {
      const nextStore = await api("/api/admin/settings", {
        method: "PATCH",
        body: JSON.stringify({
          ordersOpen: formData.get("ordersOpen") === "on",
          paymentMode: formData.get("paymentMode") || store.paymentMode,
          manualQrisUrl: formData.get("manualQrisUrl") || store.manualQrisUrl,
          storeCoordinates: {
            latitude: formData.get("storeLatitude") === null
              ? (store.storeCoordinates?.latitude ?? -7.362)
              : Number(formData.get("storeLatitude")),
            longitude: formData.get("storeLongitude") === null
              ? (store.storeCoordinates?.longitude ?? 109.9)
              : Number(formData.get("storeLongitude")),
          },
          deliveryBaseFee: formData.get("deliveryBaseFee") === null
            ? (store.deliveryBaseFee ?? 2000)
            : Number(formData.get("deliveryBaseFee")),
          deliveryPerKm: formData.get("deliveryPerKm") === null
            ? (store.deliveryPerKm ?? 2000)
            : Number(formData.get("deliveryPerKm")),
        }),
      });
      setStore(nextStore);
      setNotice("Pengaturan berhasil disimpan.");
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  async function loadMonthlyReport() {
    setError("");
    setNotice("");
    setReportLoading(true);
    try {
      const nextReport = await api(`/api/admin/reports/monthly?month=${encodeURIComponent(reportMonth)}`);
      setReport(nextReport);
    } catch (reportError) {
      setReport(null);
      setError(reportError.message);
    } finally {
      setReportLoading(false);
    }
  }

  async function exportMonthlyPdf() {
    if (!report) return;
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
      ]);
      const document = new jsPDF({ orientation: "landscape" });
      document.setFontSize(18);
      document.text("Laporan Bulanan Kedai KotaKu", 14, 16);
      document.setFontSize(11);
      document.text(`Bulan: ${report.month}`, 14, 24);
      document.text(`Pesanan terbayar: ${report.orderCount}`, 14, 31);
      document.text(`Total penjualan: ${formatRupiah(report.salesTotal)}`, 14, 38);
      document.text(`Total fee: ${formatRupiah(report.platformFeeTotal)}`, 14, 45);
      autoTable(document, {
        startY: 52,
        head: [["Tanggal", "No. pesanan", "Layanan", "Status", "Total", "Fee"]],
        body: report.orders.map((order) => [
          formatReportDate(order.createdAt),
          order.orderNumber,
          order.serviceMode,
          order.status,
          formatRupiah(order.total),
          formatRupiah(order.platformFee),
        ]),
        styles: { fontSize: 8 },
      });
      document.save(`laporan-kedai-kotaku-${report.month}.pdf`);
    } catch (exportError) {
      setError(`Gagal membuat PDF: ${exportError.message}`);
    }
  }

  async function exportMonthlyExcel() {
    if (!report) return;
    try {
      const workbook = await createReportWorkbook(report);
      downloadReportFile(
        workbook,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        `laporan-kedai-kotaku-${report.month}.xlsx`,
      );
    } catch (exportError) {
      setError(`Gagal membuat Excel: ${exportError.message}`);
    }
  }

  async function saveTelegramRoles(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    const formData = new FormData(event.currentTarget);
    const roles = {
      admin: String(formData.get("telegram-admin") || "")
        .split(/[,\s]+/)
        .map((id) => id.trim())
        .filter(Boolean),
    };
    try {
      const result = await api("/api/admin/telegram/roles", {
        method: "PUT",
        body: JSON.stringify({ roles }),
      });
      setTelegram((current) => ({ ...current, roles: result.roles }));
      setNotice("Daftar chat Telegram berhasil disimpan.");
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  async function setupTelegramWebhook() {
    setError("");
    setNotice("");
    try {
      await api("/api/admin/telegram/setup", { method: "POST", body: "{}" });
      setNotice("Webhook Telegram berhasil dipasang.");
      setTelegram((current) => ({ ...current, credentialsConfigured: true }));
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  if (authRequired) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#fffdf7] px-4 py-8 text-stone-800">
        <form onSubmit={login} className="w-full max-w-sm space-y-5 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
          <div>
            <a href="/" className="text-sm font-bold text-[#8136be]">← Kembali ke website</a>
            <h1 className="mt-4 text-2xl font-black text-[#37251f]">
              {loginRole === "developer"
                ? "Login Developer"
                : loginRole === "owner"
                  ? "Login Owner"
                  : loginRole === "operator"
                    ? "Login Operasional"
                    : "Login dashboard"}
            </h1>
            <p className="mt-1 text-sm text-stone-600">
              {loginRole === "developer"
                ? "Masukkan akun Developer untuk mengelola seluruh dashboard."
                : loginRole === "owner"
                  ? "Masukkan akun Owner untuk membuka laporan dan pengaturan."
                  : loginRole === "operator"
                    ? "Masukkan akun Operasional untuk mengelola pesanan."
                    : "Masuk dengan kredensial akun Anda; dashboard akan menyesuaikan otomatis."}
            </p>
          </div>
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-800">{error}</p>}
          {notice && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-bold text-green-800">{notice}</p>}
          <label className="block text-sm font-bold">
            Nama pengguna
            <input name="username" autoComplete="username" required maxLength="100" className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal" />
          </label>
          <label className="block text-sm font-bold">
            Kata sandi
            <input name="password" type="password" autoComplete="current-password" required maxLength="200" className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal" />
          </label>
          <button disabled={loggingIn} className="w-full rounded-xl bg-[#8136be] py-3 font-bold text-white disabled:opacity-60">
            {loggingIn ? "Memeriksa..." : "Masuk"}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#fffdf7] px-4 py-8 text-stone-800 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <a href="/" className="text-sm font-bold text-[#8136be]">← Kembali ke website</a>
            <h1 className="mt-2 text-3xl font-black text-[#37251f]">
              Dashboard {identity?.role === "developer" ? "Developer" : identity?.role === "owner" ? "Owner" : "Operasional"}
            </h1>
            <p className="mt-1 text-sm text-stone-600">
              {identity?.role === "developer"
                ? "Akses Developer untuk mengelola akun dan konfigurasi sistem; sesi berakhir otomatis setelah 12 jam."
                : "Sesi login admin aman dan berakhir otomatis setelah 12 jam."}
            </p>
          </div>
          <div className="flex gap-2">
            {identity?.role === "operator" && (
              <button onClick={switchToOwnerLogin} className="rounded-xl border border-stone-300 bg-white px-4 py-2 font-bold">
                Omzet Owner
              </button>
            )}
            <button onClick={async () => {
              setError("");
              setNotice("");
              if (await loadData()) setNotice("Data berhasil dimuat ulang.");
            }} className="rounded-xl border border-stone-300 bg-white px-4 py-2 font-bold">Muat ulang</button>
            <button onClick={logout} className="rounded-xl border border-red-200 bg-white px-4 py-2 font-bold text-red-700">Keluar</button>
          </div>
        </header>

        {(error || notice) && (
          <div className="sticky top-2 z-50 mt-5 space-y-2">
            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-800">{error}</p>}
            {notice && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-bold text-green-800">{notice}</p>}
          </div>
        )}

        {["developer", "owner"].includes(identity?.role) && summary && (
          <section className="mt-6 grid gap-4 sm:grid-cols-3" aria-label="Ringkasan hari ini">
            <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
              <p className="text-sm font-bold text-stone-500">Pesanan hari ini · {summary.date}</p>
              <p className="mt-2 text-3xl font-black">{summary.orderCount}</p>
            </article>
            <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
              <p className="text-sm font-bold text-stone-500">Penjualan terbayar hari ini</p>
              <p className="mt-2 text-3xl font-black text-[#e7007d]">{formatRupiah(summary.salesTotal)}</p>
            </article>
            <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
              <p className="text-sm font-bold text-stone-500">Fee platform hari ini</p>
              <p className="mt-2 text-3xl font-black text-[#8136be]">{formatRupiah(summary.platformFeeTotal || 0)}</p>
            </article>
          </section>
        )}

        <nav className="mt-7 flex gap-2 overflow-x-auto border-b border-stone-200" aria-label="Menu admin">
          {availableTabs.map((tab) => (
            <button key={tab} onClick={() => setActiveTab(tab)} className={`border-b-2 px-4 py-3 font-bold ${activeTab === tab ? "border-[#e7007d] text-[#e7007d]" : "border-transparent text-stone-500"}`}>
              {tab}
            </button>
          ))}
        </nav>

        {loading ? <p className="py-10 text-center font-semibold text-stone-500">Memuat data...</p> : (
          <>
            {activeTab === "Pesanan" && (
              <section className="mt-6 space-y-4">
                <div className="grid gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200 sm:grid-cols-[1fr_auto]">
                  <label className="block text-sm font-bold">
                    Cari pesanan
                    <input
                      type="search"
                      value={orderSearch}
                      onChange={(event) => setOrderSearch(event.target.value)}
                      placeholder="Nomor pesanan, nama, atau telepon"
                      className="mt-1 w-full rounded-lg border border-stone-300 p-3 font-normal"
                    />
                  </label>
                  <label className="block text-sm font-bold">
                    Filter status
                    <select
                      value={orderStatusFilter}
                      onChange={(event) => setOrderStatusFilter(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white p-3 sm:min-w-52"
                    >
                      <option value="all">Semua status</option>
                      <option value="MENUNGGU_PEMBAYARAN">Menunggu pembayaran</option>
                      <option value="LUNAS">Lunas</option>
                      <option value="SELESAI">Selesai</option>
                      <option value="BATAL">Batal</option>
                    </select>
                  </label>
                </div>
                {!orders.length && <p className="rounded-xl bg-white p-6 text-center text-stone-500">Belum ada pesanan tersimpan.</p>}
                {orders.length > 0 && !visibleOrders.length && <p className="rounded-xl bg-white p-6 text-center text-stone-500">Tidak ada pesanan yang cocok dengan pencarian atau filter.</p>}
                {visibleOrders.map((order) => {
                  const roleStatuses = {
                    developer: { MENUNGGU_PEMBAYARAN: ["LUNAS", "BATAL"] },
                    owner: { MENUNGGU_PEMBAYARAN: ["BATAL"] },
                    operator: { MENUNGGU_PEMBAYARAN: ["LUNAS", "BATAL"] },
                  };
                  const availableStatuses = roleStatuses[identity.role]?.[order.status] || [];
                  return (
                    <article key={order.orderNumber} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h2 className="text-lg font-black">{order.orderNumber}</h2>
                          <p className="mt-1 text-sm text-stone-600">{new Date(order.createdAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB · {order.paymentMode === "automatic" ? "MIDTRANS SNAP" : order.paymentMethod === "cash" ? "TUNAI DI TEMPAT" : "QRIS MANUAL"}</p>
                        </div>
                        <span className="rounded-full bg-purple-50 px-3 py-1 text-xs font-black text-[#8136be]">{order.status}</span>
                      </div>
                      <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                        <p><b>Pemesan:</b> {order.customerName} · <a className="text-[#8136be] underline" href={`https://wa.me/${order.customerPhone}`} target="_blank" rel="noreferrer">{order.customerPhone}</a></p>
                        <p><b>Layanan:</b> {order.serviceMode === "antar" ? `Antar · ${order.deliveryLocation}` : order.serviceMode}</p>
                        {order.deliveryAddress && <p className="sm:col-span-2"><b>Alamat:</b> {order.deliveryAddress}</p>}
                        {Number.isFinite(order.deliveryLatitude) && Number.isFinite(order.deliveryLongitude) && (
                          <p className="sm:col-span-2">
                            <b>Titik lokasi:</b>{" "}
                            <a
                              className="font-bold text-[#8136be] underline"
                              href={`https://maps.google.com/?q=${order.deliveryLatitude},${order.deliveryLongitude}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Buka di Google Maps
                            </a>
                          </p>
                        )}
                      </div>
                      <ul className="mt-3 space-y-1 border-t border-stone-100 pt-3 text-sm">
                        {order.items.map((item, index) => (
                          <li key={`${item.name}-${index}`}>
                            {item.quantity}× {item.name} ({item.variant}){item.options.length ? ` · ${item.options.map((option) => option.label).join(", ")}` : ""}
                            {item.note && <span className="block text-stone-500">Catatan: {item.note}</span>}
                          </li>
                        ))}
                      </ul>
                      {["developer", "owner"].includes(identity?.role) && (
                        <p className="mt-3 text-right text-sm text-stone-500">Termasuk biaya layanan {formatRupiah(order.platformFee || 500)}</p>
                      )}
                      <p className="mt-1 text-right text-lg font-black">{formatRupiah(order.total)}</p>
                      {availableStatuses.length > 0 && (
                        <div className="mt-3 flex flex-wrap justify-end gap-2">
                          {availableStatuses.map((status) => (
                            <button key={status} onClick={() => changeStatus(order, status)} className={`rounded-lg px-4 py-2 text-sm font-bold ${status === "BATAL" ? "border border-red-200 text-red-700" : "bg-[#8136be] text-white"}`}>
                              Tandai {status}
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            )}

            {activeTab === "Akun & Akses" && identity?.role === "developer" && (
              <section className="mt-6 grid max-w-3xl gap-5">
                <div className="rounded-2xl bg-purple-50 p-5 ring-1 ring-purple-100">
                  <h2 className="text-xl font-black text-[#37251f]">Akun & akses</h2>
                  <p className="mt-1 text-sm text-stone-700">
                    Area khusus Developer untuk mengelola akses Owner dan Operasional. Akun Owner digunakan untuk laporan, sedangkan Operasional hanya mengelola pesanan.
                  </p>
                </div>
                <form onSubmit={saveOwnerAccount} className="space-y-4 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
                  <div>
                    <h2 className="text-xl font-black">Akun Owner</h2>
                    <p className="mt-1 text-sm text-stone-600">
                      {ownerConfigured
                        ? `Username Owner saat ini: ${ownerUsername}. Menyimpan ulang akan mengganti username atau password serta mencabut sesi Owner lama.`
                        : "Buat akun Owner baru. Akun ini diperlukan agar dashboard laporan dan pengaturan memiliki login tersendiri."}
                    </p>
                  </div>
                  <label className="block text-sm font-bold">
                    Username Owner
                    <input name="ownerUsername" value={ownerUsername} onChange={(event) => setOwnerUsername(event.target.value)} required maxLength="100" autoComplete="username" className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                  </label>
                  <label className="block text-sm font-bold">
                    Password Owner baru (minimal 16 karakter)
                    <input name="ownerPassword" type="password" autoComplete="new-password" required minLength="16" maxLength="200" className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                  </label>
                  <button className="rounded-lg bg-[#8136be] px-5 py-3 font-bold text-white">
                    {ownerConfigured ? "Simpan akun Owner" : "Buat akun Owner"}
                  </button>
                </form>
                <form onSubmit={saveOperatorPassword} className="space-y-4 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
                  <div>
                    <h2 className="text-xl font-black">Akun Operasional bersama</h2>
                    <p className="mt-1 text-sm text-stone-600">
                      Username: <b>operasional</b>. Akun ini dapat mengelola pesanan, tetapi tidak dapat melihat ringkasan omzet atau pengaturan Owner.
                    </p>
                    <p className="mt-1 text-sm text-amber-800">Karena password dipakai bersama, riwayat tindakan hanya mencatat akun Operasional, bukan nama tiap pegawai.</p>
                    <p className="mt-1 text-sm text-stone-600">
                      {operatorConfigured ? "Password sudah disetel. Menggantinya akan mengakhiri sesi Operasional yang sedang aktif." : "Password belum disetel; akun Operasional belum dapat login."}
                    </p>
                  </div>
                  <label className="block text-sm font-bold">
                    {operatorConfigured ? "Password Operasional baru (minimal 16 karakter)" : "Password Operasional (minimal 16 karakter)"}
                    <input name="newPassword" type="password" autoComplete="new-password" required minLength="16" maxLength="200" className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                  </label>
                  <button className="rounded-lg border border-stone-300 px-5 py-3 font-bold">
                    {operatorConfigured ? "Ganti password Operasional" : "Aktifkan akun Operasional"}
                  </button>
                </form>
              </section>
            )}

            {activeTab === "Laporan" && (
              <section className="mt-6 space-y-5">
                <div className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
                  <label className="text-sm font-bold">
                    Pilih bulan laporan
                    <input
                      type="month"
                      value={reportMonth}
                      onChange={(event) => {
                        setReportMonth(event.target.value);
                        setReport(null);
                      }}
                      className="mt-2 block rounded-lg border border-stone-300 bg-white p-3"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={reportLoading || !reportMonth}
                    onClick={loadMonthlyReport}
                    className="rounded-lg bg-[#8136be] px-5 py-3 font-bold text-white disabled:opacity-50"
                  >
                    {reportLoading ? "Memuat laporan..." : "Tampilkan laporan"}
                  </button>
                  <button
                    type="button"
                    disabled={!report}
                    onClick={exportMonthlyPdf}
                    className="rounded-lg border border-stone-300 px-5 py-3 font-bold disabled:opacity-50"
                  >
                    Unduh PDF
                  </button>
                  <button
                    type="button"
                    disabled={!report}
                    onClick={exportMonthlyExcel}
                    className="rounded-lg border border-stone-300 px-5 py-3 font-bold disabled:opacity-50"
                  >
                    Unduh Excel
                  </button>
                </div>
                {report && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
                        <p className="text-sm font-bold text-stone-500">Pesanan terbayar · {report.month}</p>
                        <p className="mt-2 text-3xl font-black">{report.orderCount}</p>
                      </article>
                      <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
                        <p className="text-sm font-bold text-stone-500">Total penjualan</p>
                        <p className="mt-2 text-3xl font-black text-[#e7007d]">{formatRupiah(report.salesTotal)}</p>
                      </article>
                      <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
                        <p className="text-sm font-bold text-stone-500">Total fee</p>
                        <p className="mt-2 text-3xl font-black text-[#8136be]">{formatRupiah(report.platformFeeTotal)}</p>
                      </article>
                    </div>
                    {report.orders.length ? (
                      <div className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-stone-200">
                        <table className="w-full min-w-[720px] text-left text-sm">
                          <thead className="bg-stone-50 text-xs uppercase text-stone-500">
                            <tr>
                              <th className="px-4 py-3">Tanggal</th>
                              <th className="px-4 py-3">No. pesanan</th>
                              <th className="px-4 py-3">Layanan</th>
                              <th className="px-4 py-3">Status</th>
                              <th className="px-4 py-3 text-right">Total</th>
                              <th className="px-4 py-3 text-right">Fee</th>
                            </tr>
                          </thead>
                          <tbody>
                            {report.orders.map((order) => (
                              <tr key={order.orderNumber} className="border-t border-stone-100">
                                <td className="px-4 py-3">{formatReportDate(order.createdAt)}</td>
                                <td className="px-4 py-3 font-bold">{order.orderNumber}</td>
                                <td className="px-4 py-3">{order.serviceMode}</td>
                                <td className="px-4 py-3">{order.status}</td>
                                <td className="px-4 py-3 text-right">{formatRupiah(order.total)}</td>
                                <td className="px-4 py-3 text-right">{formatRupiah(order.platformFee)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="rounded-xl bg-white p-6 text-center text-stone-500">Tidak ada pesanan lunas pada bulan ini.</p>
                    )}
                  </>
                )}
              </section>
            )}

            {activeTab === "Menu" && (
              <section className="mt-6 grid gap-4 md:grid-cols-2">
                {menu.map((item) => (
                  <form key={`${item.id}-${item.available}-${item.variants.map((variant) => variant.price).join("-")}`} onSubmit={(event) => { event.preventDefault(); saveMenu(item, new FormData(event.currentTarget)); }} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
                    <div className="flex items-start justify-between gap-3">
                      <div><h2 className="font-black">{item.name}</h2><p className="text-xs text-stone-500">{item.category}</p></div>
                      <label className="flex items-center gap-2 text-sm font-bold">
                        <input type="checkbox" name="available" defaultChecked={item.available} className="h-4 w-4 accent-[#8136be]" />
                        Tersedia
                      </label>
                    </div>
                    <div className="mt-4 space-y-2">
                      {item.variants.map((variant) => (
                        <label key={variant.id} className="flex items-center justify-between gap-3 text-sm">
                          <span>{variant.name}</span>
                          <input name={`price-${variant.id}`} type="number" min="0" max="10000000" step="1" defaultValue={variant.price} className="w-32 rounded-lg border border-stone-300 p-2 text-right" required />
                        </label>
                      ))}
                    </div>
                    <button className="mt-4 w-full rounded-lg bg-[#8136be] py-2 font-bold text-white">Simpan menu</button>
                  </form>
                ))}
              </section>
            )}

            {activeTab === "Pengaturan" && (
              <section className="mt-6 grid max-w-3xl gap-5">
                <form onSubmit={changeOwnPassword} className="space-y-4 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
                  <div>
                    <h2 className="text-xl font-black">Password {identity?.role === "developer" ? "Developer" : "Owner"}</h2>
                    <p className="mt-1 text-sm text-stone-600">Password baru akan mengakhiri sesi lama untuk akun ini.</p>
                  </div>
                  <label className="block text-sm font-bold">
                    Password saat ini
                    <input name="currentPassword" type="password" autoComplete="current-password" required maxLength="200" className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                  </label>
                  <label className="block text-sm font-bold">
                    Password baru (minimal 16 karakter)
                    <input name="newPassword" type="password" autoComplete="new-password" required minLength="16" maxLength="200" className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                  </label>
                  <button className="rounded-lg bg-[#8136be] px-5 py-3 font-bold text-white">
                    Ganti password {identity?.role === "developer" ? "Developer" : "Owner"}
                  </button>
                </form>

                {store && (
                  <form onSubmit={saveStore} className="space-y-5 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
                    <h2 className="text-xl font-black">Pemesanan</h2>
                    <label className="flex items-center justify-between gap-4 font-bold">
                      Terima pesanan
                      <input type="checkbox" name="ordersOpen" defaultChecked={store.ordersOpen} className="h-5 w-5 accent-[#8136be]" />
                    </label>
                    {identity?.role === "developer" && (
                      <>
                        <fieldset className="grid gap-3 rounded-xl border border-stone-200 p-4 sm:grid-cols-2">
                          <legend className="px-2 text-sm font-black text-[#8136be]">Ongkir berdasarkan jarak</legend>
                          <label className="text-sm font-bold">
                            Ongkir minimum (Rp)
                            <input name="deliveryBaseFee" type="number" min="0" step="100" defaultValue={store.deliveryBaseFee ?? 2000} className="mt-1 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                          </label>
                          <label className="text-sm font-bold">
                            Tarif per kilometer (Rp)
                            <input name="deliveryPerKm" type="number" min="0" step="100" defaultValue={store.deliveryPerKm ?? 2000} className="mt-1 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                          </label>
                          <label className="text-sm font-bold">
                            Latitude toko
                            <input name="storeLatitude" type="number" step="any" defaultValue={store.storeCoordinates?.latitude ?? -7.362} className="mt-1 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                          </label>
                          <label className="text-sm font-bold">
                            Longitude toko
                            <input name="storeLongitude" type="number" step="any" defaultValue={store.storeCoordinates?.longitude ?? 109.9} className="mt-1 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                          </label>
                          <p className="sm:col-span-2 text-xs font-normal text-stone-500">Rumus: ongkir minimum + jarak dibulatkan ke atas (km) x tarif per kilometer.</p>
                        </fieldset>
                        <fieldset>
                          <legend className="font-bold">Metode pembayaran online</legend>
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-stone-300 p-3">
                              <input type="radio" name="paymentMode" value="manual" defaultChecked={store.paymentMode !== "automatic"} />
                              <span><b>QRIS manual</b><small className="block text-stone-500">Pelanggan membayar dengan QRIS yang ditampilkan setelah memesan; bayar di tempat juga tersedia.</small></span>
                            </label>
                            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-stone-300 p-3">
                              <input type="radio" name="paymentMode" value="automatic" defaultChecked={store.paymentMode === "automatic"} />
                              <span><b>Midtrans Snap</b><small className="block text-stone-500">Pelanggan dapat memilih Snap atau bayar di tempat.</small></span>
                            </label>
                          </div>
                        </fieldset>
                        <label className="block text-sm font-bold">
                          URL gambar QRIS manual
                          <input name="manualQrisUrl" type="text" defaultValue={store.manualQrisUrl} placeholder="https://... atau /qris.png" className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                          <span className="mt-1 block font-normal text-stone-500">Gambar ini ditampilkan kepada pelanggan setelah pesanan QRIS manual dibuat.</span>
                        </label>
                        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Mode QRIS manual memakai gambar di atas dan pembayaran dikonfirmasi oleh kedai. Untuk pembayaran otomatis, aktifkan Midtrans Snap; metode yang muncul mengikuti akun Midtrans. Pastikan MIDTRANS_SERVER_KEY, mode Sandbox/Production, dan URL webhook Worker sudah sesuai. Bayar di tempat tetap tersedia.</p>
                      </>
                    )}
                    <button className="rounded-lg bg-[#8136be] px-5 py-3 font-bold text-white">Simpan pengaturan</button>
                  </form>
                )}
                {identity?.role === "developer" && telegram && (
                  <form onSubmit={saveTelegramRoles} className="space-y-5 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
                    <div>
                      <h2 className="text-xl font-black">Notifikasi Telegram</h2>
                      <p className="mt-1 text-sm text-stone-600">Secret bot disimpan di Cloudflare Worker, bukan di sini. Siapkan secret terlebih dahulu, lalu kirim /start ke bot secara privat atau di grup untuk melihat Chat ID.</p>
                    </div>
                    <label className="block text-sm font-bold">
                      Chat ID admin
                      <textarea
                        name="telegram-admin"
                        defaultValue={telegram.roles.admin.join(", ")}
                        rows="2"
                        placeholder="Pisahkan beberapa ID dengan koma atau baris baru"
                        className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal"
                      />
                    </label>
                    <p className="rounded-lg bg-purple-50 p-3 text-sm text-purple-900">Hanya chat admin yang didaftarkan di sini menerima notifikasi pesanan dan perubahan status, serta dapat menggunakan tombol aksi Telegram.</p>
                    <div className="flex flex-wrap gap-3">
                      <button className="rounded-lg bg-[#8136be] px-5 py-3 font-bold text-white">Simpan Chat ID</button>
                      <button type="button" onClick={setupTelegramWebhook} disabled={!telegram.webhookConfigured} className="rounded-lg border border-stone-300 px-5 py-3 font-bold disabled:cursor-not-allowed disabled:opacity-50">
                        {telegram.credentialsConfigured ? "Pasang / perbarui webhook" : "Pasang webhook"}
                      </button>
                    </div>
                    {!telegram.credentialsConfigured && <p className="text-sm text-amber-800">Set TELEGRAM_BOT_TOKEN dan TELEGRAM_WEBHOOK_SECRET sebagai Worker secrets sebelum memasang webhook.</p>}
                  </form>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}

export default Admin;
