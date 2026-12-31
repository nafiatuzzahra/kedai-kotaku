import Navbar from "../components/Navbar/Navbar";
import Hero from "../components/Hero/Hero";
import About from "../components/About/About";
import Menu from "../components/Menu/Menu";
import Contact from "../components/Contact/Contact";
import Footer from "../components/Footer/Footer";
import Cart from "../components/Cart/Cart";

function Home({ cart, cartCount, customerName, customerPhone, onCustomerNameChange, onCustomerPhoneChange, serviceMode, deliveryAddress, shippingRuleId, paymentConfig, onPaymentConfigChange, onServiceModeChange, onDeliveryAddressChange, onShippingRuleChange, isCartOpen, onOpenCart, onCloseCart, onUpdateCartItem, onRemoveCartItem, onAddToCart, onClearOrder }) {
  return (
    <>
      <Navbar cartCount={cartCount} onOpenCart={onOpenCart} />
      <main>
        <Hero />
        <About />
        <Menu onAddToCart={onAddToCart} onPaymentConfigChange={onPaymentConfigChange} />
        <Contact />
      </main>
      <Footer />
      <Cart
        items={cart}
        customerName={customerName}
        customerPhone={customerPhone}
        serviceMode={serviceMode}
        deliveryAddress={deliveryAddress}
        shippingRuleId={shippingRuleId}
        paymentConfig={paymentConfig}
        onCustomerNameChange={onCustomerNameChange}
        onCustomerPhoneChange={onCustomerPhoneChange}
        onServiceModeChange={onServiceModeChange}
        onDeliveryAddressChange={onDeliveryAddressChange}
        onShippingRuleChange={onShippingRuleChange}
        onClearOrder={onClearOrder}
        open={isCartOpen}
        onClose={onCloseCart}
        onUpdate={onUpdateCartItem}
        onRemove={onRemoveCartItem}
      />
    </>
  );
}

export default Home;
