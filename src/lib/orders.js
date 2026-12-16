export function createOrder({ customerName, customerPhone, items }) {
  const name = customerName.trim();
  const phone = customerPhone.trim();
  if (!name || !phone || !items.length) {
    throw new Error("Lengkapi data pemesan dan pesanan terlebih dahulu.");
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
  const total = orderItems.reduce((sum, item) => sum + item.subtotal, 0);

  return {
    id: `KK-${Date.now().toString(36).toUpperCase()}`,
    customerName: name,
    customerPhone: phone,
    items: orderItems,
    total,
  };
}

export function createWhatsAppUrl(phone, order) {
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
    "",
    "Pesanan:",
    lines,
    "",
    `Total: Rp ${order.total.toLocaleString("id-ID")}`,
  ].join("\n");

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
