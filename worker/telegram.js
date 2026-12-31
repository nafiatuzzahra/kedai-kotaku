const roleNames = Object.freeze(["admin"]);
const messageLimit = 3_500;
const chatIdPattern = /^(?:[1-9]\d{0,19}|-[1-9]\d{0,18})$/;

export function getTelegramEvent(update) {
  const callback = update?.callback_query;
  const message = callback?.message || update?.message;
  const chat = message?.chat;
  if (!chat || !["private", "group", "supergroup"].includes(chat.type)) return null;
  if (!chatIdPattern.test(String(chat.id))) return null;
  if (callback && chat.type === "private" && String(callback.from?.id) !== String(chat.id)) return null;
  return {
    chatId: String(chat.id),
    callback,
    message,
    text: update?.message?.text || "",
  };
}

export function formatOrderMessages(order, audience, status = order.status) {
  if (audience !== "admin") throw new Error("Peran notifikasi tidak valid.");
  const header = [
    `Pesanan ${order.orderNumber}`,
    ...(status === "LUNAS" ? ["PEMBAYARAN BERHASIL", "Status: LUNAS"] : [`Status: ${status}`]),
    `Layanan: ${order.serviceMode === "antar" ? `Antar · ${order.deliveryLocation}` : order.serviceMode}`,
    `Pembayaran: ${order.paymentMode === "automatic" ? "Midtrans Snap" : order.paymentMethod === "cash" ? "Tunai di tempat" : "QRIS manual"}`,
  ];
  header.push(`Pemesan: ${order.customerName}`, `WhatsApp: ${order.customerPhone}`);
  if (order.deliveryAddress) header.push(`Alamat: ${order.deliveryAddress}`);
  if (Number.isFinite(order.deliveryLatitude) && Number.isFinite(order.deliveryLongitude)) {
    header.push(`Titik lokasi: https://maps.google.com/?q=${order.deliveryLatitude},${order.deliveryLongitude}`);
  }
  header.push("", "Rincian:");

  const itemLines = order.items.map((item) => {
    const options = item.options?.length ? ` · ${item.options.map((option) => option.label).join(", ")}` : "";
    const note = item.note ? `\n  Catatan: ${item.note}` : "";
    return `• ${item.quantity}× ${item.name} (${item.variant})${options}${note}`;
  });
  const parts = [];
  let current = header.join("\n");
  for (const line of itemLines) {
    if (current.length + line.length + 2 > messageLimit) {
      parts.push(current);
      current = line;
    } else {
      current += `\n${line}`;
    }
  }
  current += `\n\nTotal: Rp ${Number(order.total).toLocaleString("id-ID")}`;
  parts.push(current.length > messageLimit ? current.slice(0, messageLimit) : current);
  return parts;
}

export function parseTelegramAction(value) {
  if (typeof value !== "string") return null;
  const match = value.match(/^(pay|complete):([A-Z0-9-]{1,48})$/);
  if (!match) return null;
  return { action: match[1], orderNumber: match[2] };
}

export function validateTelegramRoleIds(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Daftar chat Telegram tidak valid.");
  }
  const roles = {};
  for (const role of roleNames) {
    const ids = input[role];
    if (!Array.isArray(ids) || ids.length > 20) {
      throw new Error(`Daftar chat ${role} tidak valid.`);
    }
    const normalized = ids.map((id) => String(id).trim());
    if (normalized.some((id) => !chatIdPattern.test(id))) {
      throw new Error(`Chat ID ${role} harus berupa angka positif.`);
    }
    roles[role] = [...new Set(normalized)];
  }
  return roles;
}

export { roleNames };
