export function midtransApiBase(isProduction) {
  return isProduction
    ? "https://app.midtrans.com"
    : "https://app.sandbox.midtrans.com";
}

export function midtransSnapJsUrl(isProduction) {
  return isProduction
    ? "https://app.midtrans.com/snap/snap.js"
    : "https://app.sandbox.midtrans.com/snap/snap.js";
}

export async function createMidtransSnapToken(env, order) {
  if (!env.MIDTRANS_SERVER_KEY) {
    const error = new Error("MIDTRANS_SERVER_KEY belum dikonfigurasi.");
    error.status = 503;
    throw error;
  }
  if (!env.MIDTRANS_CLIENT_KEY) {
    const error = new Error("MIDTRANS_CLIENT_KEY belum dikonfigurasi.");
    error.status = 503;
    throw error;
  }
  const isProduction = env.MIDTRANS_IS_PRODUCTION === "true";
  const response = await fetch(`${midtransApiBase(isProduction)}/snap/v1/transactions`, {
    method: "POST",
    headers: {
      accept: "application/json",
      authorization: `Basic ${btoa(`${env.MIDTRANS_SERVER_KEY}:`)}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      transaction_details: {
        order_id: order.orderNumber,
        gross_amount: order.total,
      },
      customer_details: {
        first_name: order.customerName,
        phone: order.customerPhone,
      },
      item_details: [
        ...order.items.map((item, index) => ({
          id: item.menuId || `ITEM-${index + 1}`,
          price: item.unitPrice,
          quantity: item.quantity,
          name: item.name.slice(0, 50),
        })),
        ...(order.shippingFee
          ? [{ id: "SHIPPING", price: order.shippingFee, quantity: 1, name: "Ongkir" }]
          : []),
        { id: "PLATFORM-FEE", price: order.platformFee, quantity: 1, name: "Biaya layanan" },
      ],
    }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Respons Midtrans tidak valid.");
  }
  if (!response.ok || !result.token) {
    throw new Error(result.error_messages?.join(", ") || `Midtrans gagal: ${response.statusText}`);
  }
  return {
    snapToken: result.token,
    snapRedirectUrl: result.redirect_url,
  };
}

export async function getMidtransTransactionStatus(env, orderNumber) {
  if (!env.MIDTRANS_SERVER_KEY) {
    const error = new Error("MIDTRANS_SERVER_KEY belum dikonfigurasi.");
    error.status = 503;
    throw error;
  }
  const isProduction = env.MIDTRANS_IS_PRODUCTION === "true";
  const apiBase = isProduction ? "https://api.midtrans.com" : "https://api.sandbox.midtrans.com";
  const response = await fetch(`${apiBase}/v2/${encodeURIComponent(orderNumber)}/status`, {
    headers: {
      accept: "application/json",
      authorization: `Basic ${btoa(`${env.MIDTRANS_SERVER_KEY}:`)}`,
    },
  });
  let result;
  try {
    result = await response.json();
  } catch {
    const error = new Error("Respons status Midtrans tidak valid.");
    error.status = 502;
    throw error;
  }
  if (!response.ok) {
    const error = new Error(result.status_message || `Midtrans gagal: ${response.statusText}`);
    error.status = 502;
    throw error;
  }
  return result;
}

export async function verifyMidtransSignature(serverKey, notification) {
  const source = `${notification.order_id}${notification.status_code}${notification.gross_amount}${serverKey}`;
  const digest = await crypto.subtle.digest("SHA-512", new TextEncoder().encode(source));
  const calculated = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return notification.signature_key === calculated;
}

export function midtransStatus(status, fraudStatus) {
  if (status === "settlement" || status === "capture") {
    return fraudStatus && fraudStatus !== "accept" ? null : "LUNAS";
  }
  if (status === "expire") return "KEDALUWARSA";
  if (status === "cancel" || status === "deny" || status === "failure") return "BATAL";
  return null;
}
