import { useMemo, useState } from "react";
import { FaTrash } from "react-icons/fa";
import settings from "../../data/Setting";
import { createOrder, createWhatsAppUrl } from "../../lib/orders";

function Cart({
  items,
  customerName,
  customerPhone,
  serviceMode,
  deliveryAddress,
  shippingRuleId,
  onCustomerNameChange,
  onCustomerPhoneChange,
  onServiceModeChange,
  onDeliveryAddressChange,
  onShippingRuleChange,
  onClearOrder,
  open,
  onClose,
  onUpdate,
  onRemove,
}) {
  const deliveryLocation = settings.deliveryLocations.find((location) => location.id === shippingRuleId);
  const shippingFee = serviceMode === "antar" ? (deliveryLocation?.fee || 0) : 0;
  const itemCount = items.reduce((sum, item) => sum + Number(item.quantity), 0);
  const deliveryEligible = itemCount >= settings.minimumDeliveryItems;
  const canSend = Boolean(
    customerName.trim()
      && customerPhone.trim()
      && items.length
      && serviceMode
      && (serviceMode !== "antar" || (deliveryEligible && deliveryAddress.trim() && deliveryLocation)),
  );
  const [paymentMethod, setPaymentMethod] = useState("qris");
  const order = useMemo(
    () => (canSend
      ? createOrder({
          customerName,
          customerPhone,
          items,
          serviceMode,
          deliveryAddress,
          shippingFee,
          shippingLabel: deliveryLocation?.label || "",
          deliveryLocation: deliveryLocation?.label || "",
          paymentMethod,
        })
      : null),
    [canSend, customerName, customerPhone, items, serviceMode, deliveryAddress, shippingFee, deliveryLocation, paymentMethod],
  );
  const [submitting, setSubmitting] = useState(false);
  const [serverOrder, setServerOrder] = useState(null);
  const [fallbackOrder, setFallbackOrder] = useState(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [paymentFeedback, setPaymentFeedback] = useState(null);
  const [website, setWebsite] = useState("");
  if (!open) return null;
  const subtotal = items.reduce((sum, item) => sum + item.total * item.quantity, 0);
  const total = subtotal + shippingFee + settings.serviceFee;

  async function submitOrder() {
    if (!canSend || !order || submitting) return;
    setSubmitting(true);
    setErrorMessage("");
    setFallbackOrder(null);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customerName,
          customerPhone,
          serviceMode,
          deliveryAddress,
          deliveryLocationId: shippingRuleId,
          paymentMethod,
          website,
          items: items.map((item) => ({
            menuId: item.menuId,
            variantId: item.variantId,
            quantity: Number(item.quantity),
            note: item.note || "",
            options: item.options.map((option) => ({
              groupId: option.groupId,
              valueLabel: option.label,
            })),
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status >= 500) {
          setFallbackOrder(order);
          setErrorMessage(result.error || "Pemesanan online tidak tersedia.");
        } else {
          setErrorMessage(result.error || "Periksa kembali data pesanan.");
        }
        return;
      }
      setServerOrder({ ...result, id: result.orderNumber });
    } catch {
      setFallbackOrder(order);
      setErrorMessage("Koneksi atau database sedang bermasalah. Pesanan belum tercatat; silakan konfirmasi ke kasir melalui WhatsApp.");
    } finally {
      setSubmitting(false);
    }
  }

  function startNewOrder() {
    setServerOrder(null);
    setFallbackOrder(null);
    setErrorMessage("");
    setPaymentFeedback(null);
    onClearOrder();
  }

  function payWithMidtrans() {
    const existingScript = document.querySelector("script[data-midtrans-snap]");
    setPaymentFeedback({ kind: "status", message: "Menyiapkan jendela pembayaran Midtrans..." });
    const startPayment = () => {
      if (!window.snap) {
        setPaymentFeedback({ kind: "error", message: "Midtrans Snap gagal dimuat. Muat ulang halaman lalu coba lagi." });
        return;
      }
      try {
        window.snap.pay(serverOrder.snapToken, {
          onSuccess: () => setPaymentFeedback({
            kind: "success",
            message: "Midtrans mengonfirmasi pembayaran. Status pesanan akan diperbarui melalui webhook.",
          }),
          onPending: () => setPaymentFeedback({
            kind: "status",
            message: "Pembayaran masih menunggu penyelesaian. Selesaikan instruksi pembayaran dari Midtrans.",
          }),
          onError: () => setPaymentFeedback({
            kind: "error",
            message: "Midtrans melaporkan pembayaran gagal. Coba lagi atau gunakan metode pembayaran lain.",
          }),
          onClose: () => setPaymentFeedback({
            kind: "status",
            message: "Jendela pembayaran ditutup. Jika belum membayar, klik tombol Midtrans untuk mencoba lagi.",
          }),
        });
      } catch {
        setPaymentFeedback({ kind: "error", message: "Tidak dapat membuka pembayaran Midtrans. Coba lagi." });
      }
    };
    if (existingScript) {
      startPayment();
      return;
    }
    const script = document.createElement("script");
    script.src = serverOrder.snapJsUrl;
    script.dataset.midtransSnap = "true";
    script.onload = startPayment;
    script.onerror = () => {
      script.remove();
      setPaymentFeedback({ kind: "error", message: "Layanan pembayaran Midtrans gagal dimuat. Periksa koneksi lalu coba lagi." });
    };
    document.head.appendChild(script);
  }

  return (
    <div className="fixed inset-0 z-[70] bg-black/45" onClick={onClose}>
      <aside className="ml-auto flex h-full w-full max-w-md flex-col bg-[#fffdf7] shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-stone-200 px-6 py-5">
          <div><p className="text-xs font-black tracking-[.16em] text-[#e7007d]">PESANANMU</p><h2 className="text-2xl font-black text-[#37251f]">Keranjang</h2></div>
          <button onClick={onClose} className="rounded-full p-2 text-2xl text-stone-500 hover:bg-stone-100" aria-label="Tutup keranjang">×</button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {serverOrder ? (
            <section className="space-y-4 text-center">
              <p className="text-sm font-black tracking-wide text-[#8136be]">PESANAN TERCATAT</p>
              <h3 className="text-2xl font-black text-[#37251f]">{serverOrder.orderNumber}</h3>
              <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">{serverOrder.paymentMethod === "cash" ? "Pesanan dibuat. Silakan bayar tunai saat pesanan diterima." : "Pesanan dibuat dan menunggu pembayaran QRIS."}</p>
              {serverOrder.notificationWarning && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{serverOrder.paymentMethod === "cash" ? "Pesanan sudah tercatat. Mohon konfirmasi pesanan kepada kedai melalui WhatsApp agar segera diproses." : "Pesanan sudah tercatat. Mohon kirim bukti pembayaran dan konfirmasi pesanan kepada kedai melalui WhatsApp agar segera diproses."}</p>}
              <p className="text-2xl font-black">{`Rp ${serverOrder.total.toLocaleString("id-ID")}`}</p>
              {paymentFeedback && (
                <p
                  role={paymentFeedback.kind === "error" ? "alert" : "status"}
                  aria-live="polite"
                  className={`rounded-xl p-3 text-sm font-semibold ${
                    paymentFeedback.kind === "error"
                      ? "bg-red-50 text-red-800"
                      : paymentFeedback.kind === "success"
                        ? "bg-green-50 text-green-800"
                        : "bg-purple-50 text-purple-900"
                  }`}
                >
                  {paymentFeedback.message}
                </p>
              )}
              {serverOrder.paymentMode === "automatic" && serverOrder.snapToken && (
                <button type="button" onClick={payWithMidtrans} className="w-full rounded-xl bg-[#8136be] py-3 font-bold text-white hover:bg-[#6d2aa2]">
                  Bayar otomatis dengan Midtrans
                </button>
              )}
              {serverOrder.paymentMethod === "cash" ? (
                <p className="rounded-xl bg-green-50 p-4 text-sm font-semibold text-green-800">Pembayaran tunai dilakukan saat pesanan diterima.</p>
              ) : serverOrder.paymentMode === "automatic" ? (
                <p className="rounded-xl bg-purple-50 p-4 text-sm font-semibold text-purple-900">Selesaikan pembayaran melalui Midtrans. Status pesanan akan diperbarui otomatis setelah pembayaran terkonfirmasi.</p>
              ) : serverOrder.manualQrisUrl ? (
                <figure className="rounded-xl border border-stone-200 bg-white p-3">
                  <img src={serverOrder.manualQrisUrl} alt="QRIS Kedai KotaKu" onError={(event) => { event.currentTarget.hidden = true; }} className="mx-auto max-h-80 max-w-full rounded-lg object-contain" />
                </figure>
              ) : (
                <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">QRIS belum diatur. Hubungi kedai melalui WhatsApp untuk meminta kode pembayaran.</p>
              )}
              {serverOrder.paymentMethod !== "cash" && serverOrder.paymentMode !== "automatic" && <p className="rounded-xl bg-purple-50 p-3 text-sm font-semibold text-[#8136be]">Setelah membayar melalui QRIS, mohon konfirmasi pembayaran beserta bukti transfer melalui WhatsApp.</p>}
              {serverOrder.paymentMode !== "automatic" && (
                <a href={createWhatsAppUrl(settings.whatsapp, serverOrder)} target="_blank" rel="noreferrer" className="block rounded-xl bg-[#e7007d] py-3 font-bold text-white">{serverOrder.paymentMethod === "cash" ? "Konfirmasi pesanan lewat WhatsApp" : "Kirim bukti / konfirmasi lewat WhatsApp"}</a>
              )}
              <button onClick={startNewOrder} className="w-full rounded-xl border border-stone-300 py-3 font-bold">Pesan lagi</button>
            </section>
          ) : fallbackOrder ? (
            <section className="space-y-4">
              <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{errorMessage}</p>
              <p className="text-sm text-stone-600">Keranjang ini belum tersimpan di sistem. Total yang tercantum hanya perkiraan dan perlu dikonfirmasi kasir.</p>
              {fallbackOrder.paymentMethod === "cash" ? (
                <p className="rounded-xl bg-green-50 p-4 text-sm font-semibold text-green-800">Siapkan pembayaran tunai saat pesanan diterima. Pesanan belum tercatat otomatis; konfirmasikan ke kasir.</p>
              ) : (
                <>
                  <figure className="rounded-xl border border-stone-200 bg-white p-3 text-center">
                    <img src="/qris-manual.jpeg" alt="QRIS Kedai KotaKu" className="mx-auto max-h-80 max-w-full rounded-lg object-contain" />
                  </figure>
                  <p className="rounded-xl bg-purple-50 p-3 text-sm font-semibold text-[#8136be]">Setelah membayar melalui QRIS, mohon konfirmasi pembayaran beserta bukti transfer melalui WhatsApp.</p>
                </>
              )}
              <a href={createWhatsAppUrl(settings.whatsapp, fallbackOrder)} target="_blank" rel="noreferrer" className="block rounded-xl bg-[#e7007d] py-3 text-center font-bold text-white">Lanjutkan lewat WhatsApp utama</a>
              <a href={createWhatsAppUrl(settings.whatsappBackup, fallbackOrder)} target="_blank" rel="noreferrer" className="block rounded-xl border border-[#8136be] py-3 text-center font-bold text-[#8136be]">Gunakan WhatsApp cadangan</a>
              <button onClick={() => { setFallbackOrder(null); setErrorMessage(""); }} className="w-full rounded-xl py-2 text-sm font-bold text-stone-500">Kembali ke keranjang</button>
            </section>
          ) : items.length === 0 ? (
            <div className="grid h-full place-items-center text-center text-stone-500"><p className="font-bold">Keranjangmu masih kosong.</p></div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-xl border border-pink-100 bg-[#fff7fb] p-4">
                <input aria-hidden="true" tabIndex="-1" autoComplete="off" name="website" value={website} onChange={(event) => setWebsite(event.target.value)} className="absolute -left-[10000px] h-px w-px" />
                <label className="text-xs font-black tracking-wide text-[#8136be]">
                  NAMA PEMESAN
                  <input value={customerName} onChange={(event) => onCustomerNameChange(event.target.value)} className="mt-2 w-full rounded-lg border border-pink-200 bg-white p-3 text-sm font-semibold normal-case text-stone-800 outline-none" placeholder="Masukkan nama kamu" />
                </label>
                <label className="text-xs font-black tracking-wide text-[#8136be]">
                  NOMOR WHATSAPP
                  <input type="tel" value={customerPhone} onChange={(event) => onCustomerPhoneChange(event.target.value)} className="mt-2 w-full rounded-lg border border-pink-200 bg-white p-3 text-sm font-semibold normal-case text-stone-800 outline-none" placeholder="Contoh: 08123456789" />
                </label>
                <fieldset>
                  <legend className="text-xs font-black tracking-wide text-[#8136be]">PILIH LAYANAN</legend>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {[
                      ["makan-di-tempat", "Makan di tempat"],
                      ["bawa-pulang", "Bawa pulang"],
                      ["antar", "Antar ke lokasi"],
                    ].map(([value, label]) => (
                      <label key={value} className={`rounded-lg border p-3 text-center text-sm font-bold ${value === "antar" && !deliveryEligible ? "cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400" : "cursor-pointer text-stone-700"} ${serviceMode === value ? "border-[#e7007d] bg-pink-50 text-[#e7007d]" : "border-pink-200 bg-white"}`}>
                        <input type="radio" name="service-mode" value={value} checked={serviceMode === value} disabled={value === "antar" && !deliveryEligible} onChange={() => onServiceModeChange(value)} className="mr-2" />
                        {label}
                      </label>
                    ))}
                  </div>
                  {!deliveryEligible && (
                    <p className="mt-2 text-xs font-bold text-amber-700">
                      Layanan antar memerlukan minimal {settings.minimumDeliveryItems} item. Keranjang saat ini berisi {itemCount} item.
                    </p>
                  )}
                </fieldset>
                {serviceMode === "antar" && (
                  <div className="grid gap-3">
                    <fieldset>
                      <legend className="text-xs font-black tracking-wide text-[#8136be]">LOKASI PENGIRIMAN</legend>
                      <div className="mt-2 grid gap-2">
                        {settings.deliveryLocations.map((location) => (
                          <label key={location.id} className={`cursor-pointer rounded-lg border p-3 text-sm font-bold ${shippingRuleId === location.id ? "border-[#8136be] bg-purple-50 text-[#8136be]" : "border-pink-200 bg-white text-stone-700"}`}>
                            <input type="radio" name="delivery-location" value={location.id} checked={shippingRuleId === location.id} onChange={() => onShippingRuleChange(location.id)} className="mr-2" />
                            {location.label} — Rp {location.fee.toLocaleString("id-ID")}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <label className="text-xs font-black tracking-wide text-[#8136be]">
                      ALAMAT LENGKAP
                      <textarea value={deliveryAddress} onChange={(event) => onDeliveryAddressChange(event.target.value)} className="mt-2 w-full rounded-lg border border-pink-200 bg-white p-3 text-sm font-semibold normal-case text-stone-800 outline-none" rows="2" placeholder="Nama jalan, gedung, atau patokan" />
                    </label>
                  </div>
                )}
                <fieldset>
                  <legend className="text-xs font-black tracking-wide text-[#8136be]">PILIH PEMBAYARAN</legend>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {[
                      ["qris", "QRIS manual"],
                      ["cash", "Bayar di tempat"],
                    ].map(([value, label]) => (
                      <label key={value} className={`cursor-pointer rounded-lg border p-3 text-center text-sm font-bold ${paymentMethod === value ? "border-[#e7007d] bg-pink-50 text-[#e7007d]" : "border-pink-200 bg-white text-stone-700"}`}>
                        <input type="radio" name="payment-method" value={value} checked={paymentMethod === value} onChange={() => setPaymentMethod(value)} className="mr-2" />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
              {items.map((item) => (
                <article key={item.id} className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div><h3 className="font-black text-[#37251f]">{item.name}</h3><p className="mt-1 text-sm font-semibold text-[#8136be]">{item.variant}</p></div>
                    <button onClick={() => onRemove(item.id)} className="rounded-lg p-2 text-[#ef2226] hover:bg-red-50" aria-label={`Hapus ${item.name}`}><FaTrash /></button>
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <div className="flex items-center gap-3 rounded-xl bg-stone-100 p-1">
                      <button onClick={() => onUpdate(item.id, { quantity: Math.max(1, item.quantity - 1) })} className="h-8 w-8 rounded-lg bg-white text-lg">−</button>
                      <span className="w-5 text-center font-bold">{item.quantity}</span>
                      <button onClick={() => onUpdate(item.id, { quantity: item.quantity + 1 })} className="h-8 w-8 rounded-lg bg-white text-lg">+</button>
                    </div>
                    <p className="font-black text-[#e7007d]">Rp {(item.total * item.quantity).toLocaleString("id-ID")}</p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
        {items.length > 0 && !serverOrder && !fallbackOrder && (
          <div className="border-t border-stone-200 bg-white p-5">
            <div className="space-y-1 text-sm">
              <div className="flex items-center justify-between"><span className="font-bold text-stone-600">Subtotal</span><span className="font-bold">Rp {subtotal.toLocaleString("id-ID")}</span></div>
              {serviceMode === "antar" && <div className="flex items-center justify-between"><span className="font-bold text-stone-600">Ongkir</span><span className="font-bold">{deliveryLocation ? `Rp ${shippingFee.toLocaleString("id-ID")}` : "Belum dipilih"}</span></div>}
              <div className="flex items-center justify-between"><span className="font-bold text-stone-600">Biaya layanan</span><span className="font-bold">Rp {settings.serviceFee.toLocaleString("id-ID")}</span></div>
            </div>
            <div className="mt-3 flex items-center justify-between border-t pt-3"><span className="font-bold text-stone-600">Total pesanan</span><span className="text-xl font-black text-[#37251f]">Rp {total.toLocaleString("id-ID")}</span></div>
            {errorMessage && <p role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{errorMessage}</p>}
            <button disabled={!canSend || submitting} onClick={submitOrder} className={`mt-3 w-full rounded-xl py-3 text-center font-bold text-white ${canSend && !submitting ? "bg-[#e7007d] hover:bg-[#ca006d]" : "cursor-not-allowed bg-stone-300"}`}>{submitting ? "Mengirim pesanan..." : paymentMethod === "cash" ? "Buat pesanan, bayar di tempat" : "Buat pesanan dan bayar QRIS"}</button>
            <p className="mt-2 text-xs text-stone-500">Jika layanan online tidak tersedia, kami akan menyiapkan pesan WhatsApp. Pesanan WhatsApp tidak tercatat otomatis.</p>
            <button onClick={onClearOrder} className="mt-3 w-full rounded-xl py-2 text-sm font-bold text-stone-500 hover:bg-stone-100">Selesai, kosongkan keranjang</button>
          </div>
        )}
      </aside>
    </div>
  );
}
export default Cart;
