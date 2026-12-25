import test from "node:test";
import assert from "node:assert/strict";
import { calculateOrder, canTransitionOrder, STATUS } from "../worker/domain.js";

const catalog = [
  {
    data: {
      id: "minuman-test",
      name: "Minuman Test",
      variants: [{
        id: "regular",
        name: "Regular",
        price: 10_000,
        options: [{
          id: "topping",
          title: "Topping",
          type: "checkbox",
          required: true,
          values: [{ label: "Boba", price: 1_000 }, { label: "Jelly", price: 2_000 }],
        }],
      }],
    },
    available: true,
  },
];

const storeConfig = {
  minimumDeliveryItems: 3,
  deliveryLocations: [{ id: "arah kota", label: "Kota", fee: 5_000 }],
};

test("menghitung harga dari katalog server dan menyimpan opsi sebagai snapshot", () => {
  const order = calculateOrder({
    customerName: "  Ana  ",
    customerPhone: "08123456789",
    serviceMode: "bawa-pulang",
    items: [{
      menuId: "minuman-test",
      variantId: "regular",
      quantity: 2,
      options: [{ groupId: "topping", valueLabel: "Boba" }],
    }],
  }, catalog, storeConfig);

  assert.equal(order.customerName, "Ana");
  assert.equal(order.customerPhone, "628123456789");
  assert.equal(order.items[0].unitPrice, 11_000);
  assert.equal(order.subtotal, 22_000);
  assert.equal(order.platformFee, 1_000);
  assert.equal(order.total, 23_000);
  assert.equal(order.items[0].options[0].label, "Boba");
  assert.equal(order.paymentMethod, "qris");
});

test("menerima pembayaran tunai di tempat dan menolak metode pembayaran tidak dikenal", () => {
  const input = {
    customerName: "Ana",
    customerPhone: "08123456789",
    serviceMode: "bawa-pulang",
    paymentMethod: "cash",
    items: [{
      menuId: "minuman-test",
      variantId: "regular",
      quantity: 1,
      options: [{ groupId: "topping", valueLabel: "Boba" }],
    }],
  };
  assert.equal(calculateOrder(input, catalog, storeConfig).paymentMethod, "cash");
  assert.throws(
    () => calculateOrder({ ...input, paymentMethod: "unknown" }, catalog, storeConfig),
    (error) => error.status === 400,
  );
});

test("menolak menu habis, opsi palsu, jumlah tidak valid, dan data pemesan tidak valid", () => {
  const invalidOrders = [
    { items: [{ menuId: "minuman-test", variantId: "regular", quantity: 1 }], customerName: "Ana", customerPhone: "08123456789", serviceMode: "bawa-pulang" },
    { items: [{ menuId: "unknown", variantId: "regular", quantity: 1 }], customerName: "Ana", customerPhone: "08123456789", serviceMode: "bawa-pulang" },
    { items: [{ menuId: "minuman-test", variantId: "regular", quantity: 0 }], customerName: "Ana", customerPhone: "08123456789", serviceMode: "bawa-pulang" },
    { items: [{ menuId: "minuman-test", variantId: "regular", quantity: 1, options: [{ groupId: "topping", valueLabel: "Gratis" }] }], customerName: "Ana", customerPhone: "08123456789", serviceMode: "bawa-pulang" },
    { items: [{ menuId: "minuman-test", variantId: "regular", quantity: 1 }], customerName: "Ana", customerPhone: "not-a-phone", serviceMode: "bawa-pulang" },
  ];

  for (const input of invalidOrders) {
    assert.throws(() => calculateOrder(input, catalog, storeConfig), (error) => error.status === 400);
  }
  assert.throws(
    () => calculateOrder(invalidOrders[0], [{ ...catalog[0], available: false }], storeConfig),
    (error) => error.status === 400,
  );
});

test("memeriksa syarat layanan antar dan lokasi dari konfigurasi server", () => {
  const input = {
    customerName: "Ana",
    customerPhone: "08123456789",
    serviceMode: "antar",
    deliveryAddress: "Jl. Argopeni",
    deliveryLocationId: "arah kota",
    items: [{
      menuId: "minuman-test",
      variantId: "regular",
      quantity: 3,
      options: [{ groupId: "topping", valueLabel: "Boba" }],
    }],
  };
  const order = calculateOrder(input, catalog, storeConfig);
  assert.equal(order.shippingFee, 5_000);
  assert.equal(order.platformFee, 1_000);
  assert.equal(order.total, 39_000);
  assert.throws(
    () => calculateOrder({ ...input, items: [{ ...input.items[0], quantity: 2 }] }, catalog, storeConfig),
    (error) => error.status === 400,
  );
  assert.throws(
    () => calculateOrder({ ...input, deliveryLocationId: "invalid" }, catalog, storeConfig),
    (error) => error.status === 400,
  );
});

test("membatasi transisi status order manual", () => {
  assert.equal(canTransitionOrder(STATUS.pending, STATUS.paid), true);
  assert.equal(canTransitionOrder(STATUS.paid, STATUS.complete), true);
  assert.equal(canTransitionOrder(STATUS.pending, STATUS.complete), false);
  assert.equal(canTransitionOrder(STATUS.complete, STATUS.paid), false);
});
