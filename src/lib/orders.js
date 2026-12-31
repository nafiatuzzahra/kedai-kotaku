import settings from "../data/Setting.js";

export function createOrder({
  customerName,
  customerPhone,
  items,
  serviceMode,
  deliveryAddress,
  shippingFee = 0,
  shippingLabel = "",
  deliveryLocation = "",
  paymentMethod = "qris",
}) {
  const name = customerName.trim();
  const phone = customerPhone.trim();
  const address = (deliveryAddress || "").trim();
  if (!name || !phone || !items.length || !serviceMode) {
    throw new Error("Lengkapi data pemesan dan pesanan terlebih dahulu.");
  }
  if (serviceMode === "antar" && (!address || !deliveryLocation)) {
    throw new Error("Lengkapi alamat dan lokasi pengiriman.");
  }
  if (
    serviceMode === "antar"
    && items.reduce((sum, item) => sum + Number(item.quantity), 0) < 3
  ) {
    throw new Error("Layanan antar tersedia minimal 3 item.");
  }

  const orderItems = items.map((item) => ({
    name: item.name,
    variant: item.variant,
    options: item.options || [],
    quantity: Number(item.quantity),
    unitPrice: Number(item.total),
    subtotal: Number(item.total) * Number(item.quantity),
    note: item.note || "",
  }));
  const subtotal = orderItems.reduce((sum, item) => sum + item.subtotal, 0);
  const fee = serviceMode === "antar" ? Number(shippingFee) : 0;
  const platformFee = settings.serviceFee;
  const total = subtotal + fee + platformFee;

  return {
    id: `KK-${Date.now().toString(36).toUpperCase()}`,
    customerName: name,
    customerPhone: phone,
    items: orderItems,
    serviceMode,
    deliveryAddress: serviceMode === "antar" ? address : "",
    shippingLabel: serviceMode === "antar" ? shippingLabel : "",
    deliveryLocation: serviceMode === "antar" ? deliveryLocation : "",
    paymentMethod,
    subtotal,
    shippingFee: fee,
    platformFee,
    total,
  };
}

export function createWhatsAppUrl(phone, order) {
  const serviceLabels = {
    "makan-di-tempat": "Makan di tempat",
    "bawa-pulang": "Bawa pulang",
    antar: "Antar ke lokasi",
  };
  const lines = order.items
    .map((item) => {
      const options = item.options.map((option) => option.label).join(", ");
      const details = [item.variant, options].filter(Boolean).join(" · ");
      const note = item.note ? `\n  Catatan: ${item.note}` : "";
      return `- ${item.quantity}x ${item.name}${details ? ` (${details})` : ""}${note}`;
    })
    .join("\n");
  const message = [
    `Pesanan ${order.id}`,
    "",
    `Nama: ${order.customerName}`,
    `WhatsApp: ${order.customerPhone}`,
    `Jenis layanan: ${serviceLabels[order.serviceMode]}`,
    ...(order.serviceMode === "antar"
      ? [
        `Lokasi: ${order.deliveryLocation}`,
        `Alamat: ${order.deliveryAddress}`,
        ...(Number.isFinite(order.deliveryLatitude) && Number.isFinite(order.deliveryLongitude)
          ? [`Titik pengantaran: https://maps.google.com/?q=${order.deliveryLatitude},${order.deliveryLongitude}`]
          : []),
      ]
      : []),
    "",
    "Pesanan:",
    lines,
    "",
    `Subtotal: Rp ${order.subtotal.toLocaleString("id-ID")}`,
    ...(order.shippingFee
      ? [`Ongkir: Rp ${order.shippingFee.toLocaleString("id-ID")}`]
      : []),
    `Biaya layanan: Rp ${(order.platformFee ?? settings.serviceFee).toLocaleString("id-ID")}`,
    `Total: Rp ${order.total.toLocaleString("id-ID")}`,
    "",
    ...(order.paymentMethod === "cash"
      ? ["Mohon siapkan pembayaran tunai saat pesanan diterima."]
      : order.paymentMode === "manual"
        ? [
          "Saya sudah membayar menggunakan QRIS.",
          "Mohon cek pembayaran dan proses pesanan saya.",
          "Bukti pembayaran akan saya lampirkan pada chat ini.",
        ]
        : ["Mohon selesaikan pembayaran melalui Midtrans."]),
  ].join("\n");

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
