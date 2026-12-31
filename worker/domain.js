import settings from "../src/data/Setting.js";
import { isDeliveryAvailableAt } from "../src/lib/delivery-hours.js";
import { calculateDistanceKm, calculateDeliveryFee } from "../src/lib/delivery-fee.js";

const STATUS = Object.freeze({
  pending: "MENUNGGU_PEMBAYARAN",
  paid: "LUNAS",
  complete: "SELESAI",
  expired: "KEDALUWARSA",
  cancelled: "BATAL",
});

const serviceLabels = Object.freeze({
  "makan-di-tempat": "Makan di tempat",
  "bawa-pulang": "Bawa pulang",
  antar: "Antar ke lokasi",
});

function invalid(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function cleanText(value, maxLength, label) {
  if (typeof value !== "string") throw invalid(`${label} tidak valid.`);
  const result = value.trim();
  if (!result || result.length > maxLength) throw invalid(`${label} tidak valid.`);
  return result;
}

function normalizePhone(value) {
  if (typeof value !== "string") throw invalid("Nomor WhatsApp tidak valid.");
  const phone = value.replace(/[\s()-]/g, "").replace(/^\+/, "");
  const normalized = phone.startsWith("0") ? `62${phone.slice(1)}` : phone;
  if (!/^62\d{8,13}$/.test(normalized)) throw invalid("Nomor WhatsApp tidak valid.");
  return normalized;
}

function selectOptions(variant, requestedOptions) {
  if (!Array.isArray(requestedOptions) || requestedOptions.length > 30) {
    throw invalid("Pilihan menu tidak valid.");
  }
  const groups = variant.options || [];
  const selectedByGroup = new Map();
  for (const option of requestedOptions) {
    if (!option || typeof option.groupId !== "string" || typeof option.valueLabel !== "string") {
      throw invalid("Pilihan menu tidak valid.");
    }
    const group = groups.find((candidate) => candidate.id === option.groupId);
    const value = group?.values?.find((candidate) => candidate.label === option.valueLabel);
    if (!group || !value) throw invalid("Pilihan menu tidak tersedia.");
    const chosen = selectedByGroup.get(group.id) || [];
    if (chosen.some((candidate) => candidate.label === value.label)) {
      throw invalid("Pilihan menu tidak boleh diduplikasi.");
    }
    if (group.type !== "checkbox" && chosen.length) {
      throw invalid("Pilih satu opsi untuk setiap kategori.");
    }
    chosen.push(value);
    selectedByGroup.set(group.id, chosen);
  }
  for (const group of groups) {
    if (group.required && !selectedByGroup.has(group.id)) {
      throw invalid(`Pilih ${group.title}.`);
    }
  }
  return [...selectedByGroup.values()].flat();
}

export function calculateOrder(input, catalog, storeConfig, now = new Date()) {
  if (!input || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 40) {
    throw invalid("Keranjang tidak valid.");
  }
  const customerName = cleanText(input.customerName, 80, "Nama pemesan");
  const customerPhone = normalizePhone(input.customerPhone);
  const serviceMode = input.serviceMode;
  if (!Object.hasOwn(serviceLabels, serviceMode)) throw invalid("Jenis layanan tidak valid.");
  const paymentMethod = input.paymentMethod === undefined ? "qris" : input.paymentMethod;
  if (!["qris", "cash"].includes(paymentMethod)) throw invalid("Jenis pembayaran tidak valid.");

  const items = input.items.map((requested) => {
    if (
      !requested
      || typeof requested.menuId !== "string"
      || typeof requested.variantId !== "string"
      || !Number.isInteger(requested.quantity)
      || requested.quantity < 1
      || requested.quantity > 50
    ) {
      throw invalid("Item atau jumlah pesanan tidak valid.");
    }
    const record = catalog.find((candidate) => candidate.data.id === requested.menuId);
    if (!record || !record.available) throw invalid("Menu sedang tidak tersedia.");
    const variant = record.data.variants.find((candidate) => candidate.id === requested.variantId);
    if (!variant) throw invalid("Varian menu tidak tersedia.");

    const selected = selectOptions(variant, requested.options || []);
    const unitPrice = variant.price + selected.reduce((sum, option) => sum + option.price, 0);
    const note = requested.note === undefined ? "" : cleanText(requested.note || "-", 250, "Catatan").replace(/^-$/, "");
    return {
      name: record.data.name,
      variant: variant.name,
      options: selected.map((option) => ({ label: option.label, price: option.price })),
      quantity: requested.quantity,
      unitPrice,
      subtotal: unitPrice * requested.quantity,
      note,
    };
  });

  const subtotal = items.reduce((sum, item) => sum + item.subtotal, 0);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  let deliveryAddress = "";
  let deliveryLocation = "";
  let deliveryLatitude = null;
  let deliveryLongitude = null;
  let shippingFee = 0;
  if (serviceMode === "antar") {
    if (!isDeliveryAvailableAt(now)) {
      throw invalid("Layanan antar hanya tersedia pukul 09.00-17.00 WIB.");
    }
    if (itemCount < storeConfig.minimumDeliveryItems) {
      throw invalid(`Layanan antar memerlukan minimal ${storeConfig.minimumDeliveryItems} item.`);
    }
    deliveryAddress = cleanText(input.deliveryAddress, 300, "Alamat pengiriman");
    if (
      typeof input.deliveryLocationId === "string"
      && input.deliveryLocationId
      && !storeConfig.deliveryLocations?.some((item) => item.id === input.deliveryLocationId)
    ) {
      throw invalid("Lokasi pengiriman tidak tersedia.");
    }
    const coordinates = input.deliveryCoordinates;
    if (
      !coordinates
      || typeof coordinates.latitude !== "number"
      || !Number.isFinite(coordinates.latitude)
      || coordinates.latitude < -90
      || coordinates.latitude > 90
      || typeof coordinates.longitude !== "number"
      || !Number.isFinite(coordinates.longitude)
      || coordinates.longitude < -180
      || coordinates.longitude > 180
    ) {
      throw invalid("Titik lokasi pengantaran tidak valid.");
    }
    deliveryLatitude = coordinates.latitude;
    deliveryLongitude = coordinates.longitude;
    const storeCoordinates = storeConfig.storeCoordinates || settings.storeCoordinates;
    const distanceKm = calculateDistanceKm(storeCoordinates, coordinates);
    if (distanceKm === null || !Number.isFinite(distanceKm)) throw invalid("Jarak dari toko ke lokasi pengiriman tidak dapat dihitung.");
    deliveryLocation = `${distanceKm.toFixed(1)} km dari kedai`;
    shippingFee = calculateDeliveryFee(
      distanceKm,
      storeConfig.deliveryBaseFee ?? settings.deliveryBaseFee,
      storeConfig.deliveryPerKm ?? settings.deliveryPerKm,
    );
  }

  return {
    customerName,
    customerPhone,
    serviceMode,
    paymentMethod,
    deliveryAddress,
    deliveryLocation,
    deliveryLatitude,
    deliveryLongitude,
    items,
    subtotal,
    shippingFee,
    platformFee: settings.serviceFee,
    total: subtotal + shippingFee + settings.serviceFee,
  };
}

export function canTransitionOrder(from, to) {
  const transitions = {
    [STATUS.pending]: [STATUS.paid, STATUS.cancelled],
    [STATUS.paid]: [STATUS.complete],
    [STATUS.complete]: [],
    [STATUS.expired]: [],
    [STATUS.cancelled]: [],
  };
  return transitions[from]?.includes(to) || false;
}

export { STATUS, serviceLabels };
