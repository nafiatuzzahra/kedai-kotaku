import { useCallback, useEffect, useState } from "react";

const tabs = ["Pesanan", "Menu", "Pengaturan"];
const formatRupiah = (value) => `Rp ${Number(value).toLocaleString("id-ID")}`;

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...options.headers },
  });
  const result = await response.json();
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
  const [menu, setMenu] = useState([]);
  const [store, setStore] = useState(null);
  const [telegram, setTelegram] = useState(null);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextOrders, nextMenu, nextStore, nextSummary, nextTelegram] = await Promise.all([
        api("/api/admin/orders"),
        api("/api/admin/menu"),
        api("/api/admin/settings"),
        api("/api/admin/summary/today"),
        api("/api/admin/telegram/roles"),
      ]);
      setOrders(nextOrders);
      setMenu(nextMenu);
      setStore(nextStore);
      setSummary(nextSummary);
      setTelegram(nextTelegram);
      setAuthRequired(false);
    } catch (loadError) {
      if (loadError.status === 401) {
        setAuthRequired(true);
        setError("");
        return;
      }
      if (loadError.status === 503 && loadError.message.includes("Login admin")) {
        setAuthRequired(true);
      }
      setError(loadError.message);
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
    setLoggingIn(true);
    const formData = new FormData(event.currentTarget);
    try {
      await api("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({
          username: formData.get("username"),
          password: formData.get("password"),
        }),
      });
      await loadData();
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setLoggingIn(false);
    }
  }

  async function logout() {
    try {
      await api("/api/admin/logout", { method: "POST", body: "{}" });
      setAuthRequired(true);
      setOrders([]);
      setMenu([]);
      setStore(null);
      setSummary(null);
      setTelegram(null);
      setNotice("");
      setError("");
    } catch (logoutError) {
      setError(logoutError.message);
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
    const formData = new FormData(event.currentTarget);
    try {
      const nextStore = await api("/api/admin/settings", {
        method: "PATCH",
        body: JSON.stringify({
          ordersOpen: formData.get("ordersOpen") === "on",
          paymentMode: formData.get("paymentMode"),
          manualQrisUrl: formData.get("manualQrisUrl"),
        }),
      });
      setStore(nextStore);
      setNotice("Pengaturan berhasil disimpan.");
    } catch (actionError) {
      setError(actionError.message);
    }
  }

  async function saveTelegramRoles(event) {
    event.preventDefault();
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
            <h1 className="mt-4 text-2xl font-black text-[#37251f]">Login admin</h1>
            <p className="mt-1 text-sm text-stone-600">Masukkan kredensial admin untuk membuka dashboard.</p>
          </div>
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-800">{error}</p>}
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
            <h1 className="mt-2 text-3xl font-black text-[#37251f]">Admin Kedai KotaKu</h1>
            <p className="mt-1 text-sm text-stone-600">Sesi login admin aman dan berakhir otomatis setelah 12 jam.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={loadData} className="rounded-xl border border-stone-300 bg-white px-4 py-2 font-bold">Muat ulang</button>
            <button onClick={logout} className="rounded-xl border border-red-200 bg-white px-4 py-2 font-bold text-red-700">Keluar</button>
          </div>
        </header>

        {error && <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-800">{error}</p>}
        {notice && <p role="status" className="mt-5 rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-bold text-green-800">{notice}</p>}

        {summary && (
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
          {tabs.map((tab) => (
            <button key={tab} onClick={() => setActiveTab(tab)} className={`border-b-2 px-4 py-3 font-bold ${activeTab === tab ? "border-[#e7007d] text-[#e7007d]" : "border-transparent text-stone-500"}`}>
              {tab}
            </button>
          ))}
        </nav>

        {loading ? <p className="py-10 text-center font-semibold text-stone-500">Memuat data...</p> : (
          <>
            {activeTab === "Pesanan" && (
              <section className="mt-6 space-y-4">
                {!orders.length && <p className="rounded-xl bg-white p-6 text-center text-stone-500">Belum ada pesanan tersimpan.</p>}
                {orders.map((order) => {
                  const availableStatuses = {
                    MENUNGGU_PEMBAYARAN: ["LUNAS", "BATAL"],
                    LUNAS: ["SELESAI"],
                  }[order.status] || [];
                  return (
                    <article key={order.orderNumber} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h2 className="text-lg font-black">{order.orderNumber}</h2>
                          <p className="mt-1 text-sm text-stone-600">{new Date(order.createdAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB · {order.paymentMode.toUpperCase()}</p>
                        </div>
                        <span className="rounded-full bg-purple-50 px-3 py-1 text-xs font-black text-[#8136be]">{order.status}</span>
                      </div>
                      <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                        <p><b>Pemesan:</b> {order.customerName} · <a className="text-[#8136be] underline" href={`https://wa.me/${order.customerPhone}`} target="_blank" rel="noreferrer">{order.customerPhone}</a></p>
                        <p><b>Layanan:</b> {order.serviceMode === "antar" ? `Antar · ${order.deliveryLocation}` : order.serviceMode}</p>
                        {order.deliveryAddress && <p className="sm:col-span-2"><b>Alamat:</b> {order.deliveryAddress}</p>}
                      </div>
                      <ul className="mt-3 space-y-1 border-t border-stone-100 pt-3 text-sm">
                        {order.items.map((item, index) => (
                          <li key={`${item.name}-${index}`}>
                            {item.quantity}× {item.name} ({item.variant}){item.options.length ? ` · ${item.options.map((option) => option.label).join(", ")}` : ""}
                            {item.note && <span className="block text-stone-500">Catatan: {item.note}</span>}
                          </li>
                        ))}
                      </ul>
                      <p className="mt-3 text-right text-sm text-stone-500">Termasuk biaya layanan {formatRupiah(order.platformFee || 500)}</p>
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
                {store && (
                  <form onSubmit={saveStore} className="space-y-5 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
                    <h2 className="text-xl font-black">Pemesanan</h2>
                    <label className="flex items-center justify-between gap-4 font-bold">
                      Terima pesanan
                      <input type="checkbox" name="ordersOpen" defaultChecked={store.ordersOpen} className="h-5 w-5 accent-[#8136be]" />
                    </label>
                    <fieldset>
                      <legend className="font-bold">Metode QRIS</legend>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-stone-300 p-3">
                          <input type="radio" name="paymentMode" value="manual" defaultChecked={store.paymentMode !== "automatic"} />
                          <span><b>QRIS manual</b><small className="block text-stone-500">Tampilkan QRIS dan konfirmasi via WhatsApp.</small></span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-stone-300 p-3">
                          <input type="radio" name="paymentMode" value="automatic" defaultChecked={store.paymentMode === "automatic"} />
                          <span><b>QRIS otomatis</b><small className="block text-stone-500">Aktif setelah provider pembayaran dikonfigurasi.</small></span>
                        </label>
                      </div>
                    </fieldset>
                    <label className="block text-sm font-bold">
                      URL gambar QRIS statis
                      <input name="manualQrisUrl" type="url" defaultValue={store.manualQrisUrl} placeholder="https://... atau /qris.png" className="mt-2 w-full rounded-lg border border-stone-300 p-3 font-normal" />
                      <span className="mt-1 block font-normal text-stone-500">Gambar QRIS aktif saat ini berasal dari aset resmi yang sudah diunggah. Tanpa URL, pesanan tetap tercatat dan pelanggan diarahkan untuk meminta QRIS lewat WhatsApp.</span>
                    </label>
                    <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Tahap ini hanya mendukung pembayaran manual. Pembayaran otomatis akan ditambahkan pada tahap berikutnya.</p>
                    <button className="rounded-lg bg-[#8136be] px-5 py-3 font-bold text-white">Simpan pengaturan</button>
                  </form>
                )}
                {telegram && (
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
