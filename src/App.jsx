import { useMemo, useState } from "react";
import Home from "./pages/Home";
import Admin from "./pages/Admin";

function App() {
  if (window.location.pathname === "/admin" || window.location.pathname === "/admin/") {
    return <Admin />;
  }
  return <Storefront />;
}

function Storefront() {
  const [cart, setCart] = useState([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [serviceMode, setServiceMode] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [shippingRuleId, setShippingRuleId] = useState("");
  const [paymentConfig, setPaymentConfig] = useState({
    paymentMode: "manual",
    manualQrisUrl: "/qris-manual.png",
    storeCoordinates: { latitude: -7.362, longitude: 109.9 },
    deliveryBaseFee: 2000,
    deliveryPerKm: 2000,
  });
  const cartCount = useMemo(
    () => cart.reduce((total, item) => total + item.quantity, 0),
    [cart],
  );

  function addToCart(item) {
    setCart((current) => [...current, { ...item, id: crypto.randomUUID() }]);
  }

  function updateCartItem(id, changes) {
    setCart((current) =>
      current.map((item) => (item.id === id ? { ...item, ...changes } : item)),
    );
  }

  function removeCartItem(id) {
    setCart((current) => current.filter((item) => item.id !== id));
  }

  function clearOrder() {
    setCart([]);
    setCustomerName("");
    setCustomerPhone("");
    setServiceMode("");
    setDeliveryAddress("");
    setShippingRuleId("");
    setIsCartOpen(false);
  }

  return (
    <Home
      cart={cart}
      cartCount={cartCount}
      customerName={customerName}
      customerPhone={customerPhone}
      onCustomerNameChange={setCustomerName}
      onCustomerPhoneChange={setCustomerPhone}
      serviceMode={serviceMode}
      deliveryAddress={deliveryAddress}
      shippingRuleId={shippingRuleId}
      paymentConfig={paymentConfig}
      onServiceModeChange={setServiceMode}
      onDeliveryAddressChange={setDeliveryAddress}
      onShippingRuleChange={setShippingRuleId}
      onPaymentConfigChange={setPaymentConfig}
      isCartOpen={isCartOpen}
      onOpenCart={() => setIsCartOpen(true)}
      onCloseCart={() => setIsCartOpen(false)}
      onUpdateCartItem={updateCartItem}
      onRemoveCartItem={removeCartItem}
      onAddToCart={addToCart}
      onClearOrder={clearOrder}
    />
  );
}

export default App;
