import test from "node:test";
import assert from "node:assert/strict";
import { calculateDistanceKm, calculateDeliveryFee } from "../src/lib/delivery-fee.js";

test("menghitung ongkir dari jarak titik toko dan pengiriman", () => {
  const store = { latitude: -7.362, longitude: 109.9 };
  const delivery = { latitude: -7.371, longitude: 109.91 };
  const distance = calculateDistanceKm(store, delivery);

  assert.ok(distance > 1 && distance < 2);
  assert.equal(calculateDeliveryFee(distance, 2_000, 2_000), 6_000);
});
