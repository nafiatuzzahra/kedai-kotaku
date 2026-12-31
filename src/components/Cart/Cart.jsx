import { useEffect, useMemo, useState } from "react";
import { FaTrash, FaWhatsapp } from "react-icons/fa";
import settings from "../../data/Setting";
import { deliveryHours, isDeliveryAvailableAt } from "../../lib/delivery-hours";
import { createOrder, createWhatsAppUrl } from "../../lib/orders";
import { calculateDistanceKm, calculateDeliveryFee } from "../../lib/delivery-fee";
import DeliveryLocationPicker from "./DeliveryLocationPicker";

function Cart({
  items,
  customerName,
  customerPhone,
  serviceMode,
  deliveryAddress,
  shippingRuleId,
  paymentConfig,
  onCustomerNameChange,
  onCustomerPhoneChange,
  onServiceModeChange,
  onDeliveryAddressChange,
  onClearOrder,
  open,
  onClose,
  onUpdate,
  onRemove,
}) {
  const storeCoordinates = paymentConfig.storeCoordinates || settings.storeCoordinates;
  const [deliveryPoint, setDeliveryPoint] = useState(null);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const deliveryDistanceKm = serviceMode === "antar" && deliveryPoint
    ? calculateDistanceKm(storeCoordinates, deliveryPoint)
    : null;
  const shippingFee = serviceMode === "antar" && deliveryDistanceKm !== null
    ? calculateDeliveryFee(
        deliveryDistanceKm,
        paymentConfig.deliveryBaseFee ?? settings.deliveryBaseFee,
        paymentConfig.deliveryPerKm ?? settings.deliveryPerKm,
      )
    : 0;
  const deliveryLocation = deliveryDistanceKm !== null
    ? `${deliveryDistanceKm.toFixed(1)} km dari kedai`
    : "";
  const itemCount = items.reduce((sum, item) => sum + Number(item.quantity), 0);
  const deliveryEligible = itemCount >= settings.minimumDeliveryItems;
  const deliveryAvailable = isDeliveryAvailableAt(currentTime);
  const canSend = Boolean(
    customerName.trim()
      && customerPhone.trim()
      && items.length
      && serviceMode
      && (serviceMode !== "antar" || (deliveryAvailable && deliveryEligible && deliveryAddress.trim() && deliveryLocation && deliveryPoint)),
  );
  const order = useMemo(
    () => (canSend
      ? createOrder({
          customerName,
          customerPhone,
          items,
          serviceMode,
          deliveryAddress,
          shippingFee,
          shippingLabel: deliveryLocation,
          deliveryLocation,
        })
      : null),
    [canSend, customerName, customerPhone, items, serviceMode, deliveryAddress, shippingFee, deliveryLocation],
  );
  const [submitting, setSubmitting] = useState(false);
  const [serverOrder, setServerOrder] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("qris");
  const [errorMessage, setErrorMessage] = useState("");
  const [paymentFeedback, setPaymentFeedback] = useState(null);
  const [website, setWebsite] = useState("");
  const activeOrderNumber = serverOrder?.orderNumber;
  const activeOrderPaymentMethod = serverOrder?.paymentMethod;
  const activeOrderPaymentMode = serverOrder?.paymentMode;
  const activeOrderStatus = serverOrder?.status;

  useEffect(() => {
    if (!open) return undefined;
    const intervalId = window.setInterval(() => setCurrentTime(new Date()), 30_000);
    return () => window.clearInterval(intervalId);
  }, [open]);

  useEffect(() => {
    if (!open || !activeOrderNumber || activeOrderPaymentMethod === "cash" || activeOrderStatus === "LUNAS" || activeOrderStatus === "SELESAI") {
      return undefined;
    }

    let active = true;
    let timeoutId;
    async function checkPaymentStatus() {
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(activeOrderNumber)}`);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Status pesanan tidak dapat diperiksa.");
        if (!active) return;
        setServerOrder((current) => current ? { ...current, status: result.status } : current);
        if (result.status === "LUNAS" || result.status === "SELESAI") {
          setPaymentFeedback({
            kind: "success",
            message: "Pembayaran berhasil. Silakan menunggu pesanan.",
          });
          return;
        }
        if (paymentFeedback?.kind === "error") {
          setPaymentFeedback({
            kind: "status",
            message: activeOrderPaymentMode === "automatic"
              ? "Menunggu konfirmasi pembayaran dari Midtrans..."
              : "Menunggu konfirmasi pembayaran dari kedai...",
          });
        }
      } catch {
        if (active) {
          setPaymentFeedback({
            kind: "status",
            message: "Menunggu konfirmasi pembayaran dari kedai...",
          });
        }
      }
      if (active) timeoutId = window.setTimeout(checkPaymentStatus, 3000);
    }

    checkPaymentStatus();
    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [open, activeOrderNumber, activeOrderPaymentMethod, activeOrderPaymentMode, activeOrderStatus, paymentFeedback?.kind]);

  if (!open) return null;
  const subtotal = items.reduce((sum, item) => sum + item.total * item.quantity, 0);
  const total = subtotal + shippingFee + settings.serviceFee;
  const paymentSucceeded = paymentFeedback?.kind === "success"
    || serverOrder?.status === "LUNAS"
    || serverOrder?.status === "SELESAI";
  const showManualQrisCheckout = serverOrder?.paymentMethod === "qris"
    && serverOrder?.paymentMode === "manual"
    && Boolean(serverOrder.manualQrisUrl);

  async function submitOrder() {
    if (!canSend || !order || submitting) return;
    if (serviceMode === "antar" && !isDeliveryAvailableAt()) {
      setErrorMessage(`Layanan antar hanya tersedia pukul ${deliveryHours.opensAt.slice(0, 2)}.00-${deliveryHours.closesAt.slice(0, 2)}.00 WIB.`);
      return;
    }
    setSubmitting(true);
    setErrorMessage("");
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
          deliveryCoordinates: serviceMode === "antar" ? deliveryPoint : null,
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
        setErrorMessage(result.error || "Pemesanan atau pembayaran tidak dapat dimulai.");
        return;
      }
      const createdOrder = { ...result, id: result.orderNumber };
      setServerOrder(createdOrder);
      if (createdOrder.paymentMethod === "cash") {
        setPaymentFeedback({ kind: "status", message: "Bayar tunai saat pesanan diterima." });
        return;
      }
      if (createdOrder.paymentMode === "manual") {
        return;
      }
      if (!createdOrder.snapToken || !createdOrder.snapJsUrl || !createdOrder.snapClientKey) {
        setPaymentFeedback({
          kind: "error",
          message: "Midtrans belum dikonfigurasi lengkap untuk membuka pembayaran. Hubungi kedai sebelum mencoba lagi.",
        });
        return;
      }
      payWithMidtrans(
        createdOrder.orderNumber,
        createdOrder.snapToken,
        createdOrder.snapJsUrl,
        createdOrder.snapClientKey,
      );
    } catch {
      setErrorMessage("Koneksi bermasalah. Pesanan dan pembayaran belum dapat diproses; silakan coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  function startNewOrder() {
    setServerOrder(null);
    setPaymentMethod("qris");
    setErrorMessage("");
    setPaymentFeedback(null);
    onClearOrder();
  }

  function payWithMidtrans(orderNumber, snapToken, snapJsUrl, snapClientKey) {
    const existingScript = document.querySelector("script[data-midtrans-snap]");
    setPaymentFeedback({ kind: "status", message: "Menyiapkan jendela pembayaran Midtrans..." });
    const startPayment = () => {
      if (!window.snap) {
        setPaymentFeedback({ kind: "error", message: "Midtrans Snap gagal dimuat. Muat ulang halaman lalu coba lagi." });
        return;
      }
      try {
        window.snap.pay(snapToken, {
          onSuccess: async () => {
            setPaymentFeedback({
              kind: "status",
              message: "Mengonfirmasi pembayaran dengan Midtrans...",
            });
            try {
              const response = await fetch(`/api/orders/${encodeURIComponent(orderNumber)}/verify-payment`, {
                method: "POST",
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || "Status pembayaran belum dapat diverifikasi.");
              setServerOrder((current) => current ? { ...current, status: result.status } : current);
              setPaymentFeedback(result.status === "LUNAS" || result.status === "SELESAI"
                ? { kind: "success", message: "Pembayaran berhasil. Silakan menunggu pesanan." }
                : { kind: "status", message: "Pembayaran diterima. Menunggu konfirmasi akhir dari Midtrans..." });
            } catch {
              setPaymentFeedback({
                kind: "error",
                message: "Pembayaran terdeteksi, tetapi status pesanan belum dapat dikonfirmasi. Menunggu pembaruan otomatis.",
              });
            }
          },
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
      if (existingScript.getAttribute("data-client-key") !== snapClientKey) {
        setPaymentFeedback({ kind: "error", message: "Kunci Client Midtrans berbeda dari skrip yang sudah dimuat. Muat ulang halaman lalu coba kembali." });
        return;
      }
      startPayment();
      return;
    }
    const script = document.createElement("script");
    script.src = snapJsUrl;
    script.dataset.midtransSnap = "true";
    script.setAttribute("data-client-key", snapClientKey);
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
              {!paymentSucceeded && (
                <p className={`text-sm font-black tracking-wide ${serverOrder.paymentMethod !== "cash" && serverOrder.status === "MENUNGGU_PEMBAYARAN" ? "text-[#8136be]" : "text-green-700"}`}>
                  {serverOrder.paymentMethod !== "cash" && serverOrder.status === "MENUNGGU_PEMBAYARAN"
                    ? "STATUS: MENUNGGU PEMBAYARAN"
                    : "PESANAN TERCATAT"}
                </p>
              )}
              <h3 className="text-2xl font-black text-[#37251f]">{serverOrder.orderNumber}</h3>
              {paymentSucceeded ? (
                <p role="status" aria-live="polite" className="rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-800">
                  {paymentFeedback?.message || "Pembayaran berhasil. Silakan menunggu pesanan."}
                </p>
              ) : showManualQrisCheckout ? (
                <>
                  <div className="rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-sm">
                    <p className="text-xs font-black uppercase tracking-wide text-stone-500">Total pembayaran</p>
                    <p className="mt-1 text-2xl font-black text-[#37251f]">
                      {`Rp ${serverOrder.total.toLocaleString("id-ID")}`}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-purple-50 p-4 text-left">
                    <p className="text-sm font-black text-purple-950">Cara membayar</p>
                    <ol className="mt-3 space-y-3 text-sm font-medium text-purple-950">
                      <li className="flex gap-3">
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-xs font-black text-[#8136be]">1</span>
                        <span>Pindai QRIS di bawah dan selesaikan pembayaran.</span>
                      </li>
                      <li className="flex gap-3">
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-xs font-black text-[#8136be]">2</span>
                        <span>Konfirmasi lewat WhatsApp dan lampirkan bukti pembayaran.</span>
                      </li>
                    </ol>
                  </div>
                  <div className="rounded-2xl border border-stone-200 bg-white p-4">
                    <img
                      src={serverOrder.manualQrisUrl}
                      alt="QRIS manual Kedai KotaKu"
                      className="mx-auto h-auto w-full max-w-[240px] rounded-lg"
                    />
                    <a
                      href={serverOrder.manualQrisUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-3 inline-block text-sm font-bold text-[#8136be] underline underline-offset-2"
                    >
                      Buka QRIS ukuran penuh
                    </a>
                  </div>
                  <a
                    href={createWhatsAppUrl(settings.whatsapp, serverOrder)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 font-bold text-white transition hover:bg-green-700"
                  >
                    <FaWhatsapp size={20} />
                    Sudah bayar? Konfirmasi via WhatsApp
                  </a>
                  <p role="status" aria-live="polite" className="rounded-xl bg-stone-100 p-3 text-sm font-medium text-stone-700">
                    {paymentFeedback?.message || "Setelah mengirim bukti pembayaran, tunggu konfirmasi dari kedai."}
                  </p>
                </>
              ) : (
                <>
                  <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
                    {serverOrder.paymentMethod === "cash"
                      ? "Pesanan tercatat. Bayar tunai saat pesanan diterima."
                      : serverOrder.paymentMode === "manual"
                        ? "Pesanan tercatat."
                        : serverOrder.snapToken
                        ? "Pesanan tercatat. Selesaikan pembayaran melalui Midtrans."
                        : "Pesanan tercatat, tetapi pembayaran belum siap dibuka."}
                  </p>
                  <p className="text-2xl font-black">{`Rp ${serverOrder.total.toLocaleString("id-ID")}`}</p>
                </>
              )}
              {!paymentSucceeded && paymentFeedback && !showManualQrisCheckout && (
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
              {serverOrder.snapToken && !paymentSucceeded && (
                <button type="button" onClick={() => payWithMidtrans(serverOrder.orderNumber, serverOrder.snapToken, serverOrder.snapJsUrl, serverOrder.snapClientKey)} className="w-full rounded-xl bg-[#8136be] py-3 font-bold text-white hover:bg-[#6d2aa2]">
                  Buka pembayaran Midtrans
                </button>
              )}
              <button onClick={startNewOrder} className="w-full rounded-xl border border-stone-300 py-3 font-bold">Pesan lagi</button>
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
                      <label key={value} className={`rounded-lg border p-3 text-center text-sm font-bold ${value === "antar" && (!deliveryEligible || !deliveryAvailable) ? "cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400" : "cursor-pointer text-stone-700"} ${serviceMode === value ? "border-[#e7007d] bg-pink-50 text-[#e7007d]" : "border-pink-200 bg-white"}`}>
                        <input type="radio" name="service-mode" value={value} checked={serviceMode === value} disabled={value === "antar" && (!deliveryEligible || !deliveryAvailable)} onChange={() => onServiceModeChange(value)} className="mr-2" />
                        {label}
                      </label>
                    ))}
                  </div>
                  <p className="mt-2 text-xs font-bold text-stone-600">
                    Antar ke lokasi tersedia pukul {deliveryHours.opensAt.slice(0, 2)}.00-{deliveryHours.closesAt.slice(0, 2)}.00 WIB.
                  </p>
                  {!deliveryEligible && (
                    <p className="mt-2 text-xs font-bold text-amber-700">
                      Layanan antar memerlukan minimal {settings.minimumDeliveryItems} item. Keranjang saat ini berisi {itemCount} item.
                    </p>
                  )}
                  {!deliveryAvailable && (
                    <p role="status" className="mt-2 text-xs font-bold text-amber-700">
                      Layanan antar sedang tidak tersedia. Silakan pilih layanan lain.
                    </p>
                  )}
                </fieldset>
                {serviceMode === "antar" && (
                  <div className="grid gap-3">
                    <label className="text-xs font-black tracking-wide text-[#8136be]">
                      ALAMAT LENGKAP
                      <textarea value={deliveryAddress} onChange={(event) => onDeliveryAddressChange(event.target.value)} className="mt-2 w-full rounded-lg border border-pink-200 bg-white p-3 text-sm font-semibold normal-case text-stone-800 outline-none" rows="2" placeholder="Nama jalan, gedung, atau patokan" />
                    </label>
                    <fieldset>
                      <legend className="text-xs font-black tracking-wide text-[#8136be]">TITIK LOKASI PENGANTARAN</legend>
                      <div className="mt-2">
                        <DeliveryLocationPicker
                          value={deliveryPoint}
                          onChange={setDeliveryPoint}
                          storeCoordinates={storeCoordinates}
                        />
                        {deliveryDistanceKm !== null && (
                          <div className="mt-2 rounded-lg bg-purple-50 p-3 text-sm text-purple-900">
                            <b>Jarak: {deliveryDistanceKm.toFixed(1)} km</b>
                            <span className="block font-semibold">Ongkir: Rp {shippingFee.toLocaleString("id-ID")}</span>
                          </div>
                        )}
                      </div>
                    </fieldset>
                  </div>
                )}
                <fieldset>
                  <legend className="text-xs font-black tracking-wide text-[#8136be]">PILIH PEMBAYARAN</legend>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {[
                      ["qris", paymentConfig.paymentMode === "automatic" ? "Metode pembayaran lain" : "QRIS manual", paymentConfig.paymentMode === "automatic" ? "Pilih cara pembayaran online pada halaman Midtrans." : "Scan QRIS setelah pesanan dibuat; pembayaran dikonfirmasi oleh kedai."],
                      ["cash", "Bayar di tempat", "Bayar tunai saat pesanan diterima."],
                    ].map(([value, label, description]) => (
                      <label key={value} className={`cursor-pointer rounded-lg border p-3 text-sm ${paymentMethod === value ? "border-[#e7007d] bg-pink-50 text-[#e7007d]" : "border-pink-200 bg-white text-stone-700"}`}>
                        <input type="radio" name="payment-method" value={value} checked={paymentMethod === value} onChange={() => setPaymentMethod(value)} className="mr-2" />
                        <span className="font-bold">{label}</span>
                        <small className="mt-1 block pl-6 text-stone-500">{description}</small>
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
        {items.length > 0 && !serverOrder && (
          <div className="border-t border-stone-200 bg-white p-5">
            <div className="space-y-1 text-sm">
              <div className="flex items-center justify-between"><span className="font-bold text-stone-600">Subtotal</span><span className="font-bold">Rp {subtotal.toLocaleString("id-ID")}</span></div>
              {serviceMode === "antar" && <div className="flex items-center justify-between"><span className="font-bold text-stone-600">Ongkir</span><span className="font-bold">{deliveryLocation ? `Rp ${shippingFee.toLocaleString("id-ID")}` : "Belum dipilih"}</span></div>}
              <div className="flex items-center justify-between"><span className="font-bold text-stone-600">Biaya layanan</span><span className="font-bold">Rp {settings.serviceFee.toLocaleString("id-ID")}</span></div>
            </div>
            <div className="mt-3 flex items-center justify-between border-t pt-3"><span className="font-bold text-stone-600">Total pesanan</span><span className="text-xl font-black text-[#37251f]">Rp {total.toLocaleString("id-ID")}</span></div>
            {errorMessage && <p role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{errorMessage}</p>}
            <button disabled={!canSend || submitting} onClick={submitOrder} className={`mt-3 w-full rounded-xl py-3 text-center font-bold text-white ${canSend && !submitting ? "bg-[#e7007d] hover:bg-[#ca006d]" : "cursor-not-allowed bg-stone-300"}`}>{submitting ? "Membuat pesanan..." : paymentMethod === "cash" ? "Pesan, bayar di tempat" : "Pesan dan bayar"}</button>
            <p className="mt-2 text-xs text-stone-500">{paymentMethod === "cash" ? "Pesanan akan menunggu konfirmasi pembayaran oleh kedai melalui Telegram." : paymentConfig.paymentMode === "automatic" ? "Snap akan menampilkan metode pembayaran yang aktif pada akun Midtrans." : "QRIS manual akan ditampilkan setelah pesanan dibuat."}</p>
            <button onClick={onClearOrder} className="mt-3 w-full rounded-xl py-2 text-sm font-bold text-stone-500 hover:bg-stone-100">Selesai, kosongkan keranjang</button>
          </div>
        )}
      </aside>
    </div>
  );
}
export default Cart;
