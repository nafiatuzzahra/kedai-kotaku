import { useEffect, useState } from "react";
import makanan from "../../data/makanan";
import minuman from "../../data/minuman";
import MenuTabs from "./MenuTabs";
import MenuBook from "./MenuBook";
import MenuModal from "./MenuModal";

function Menu({ onAddToCart, onPaymentConfigChange }) {
  const [active, setActive] = useState("Makanan");
  const [selectedMenu, setSelectedMenu] = useState(null);
  const [catalog, setCatalog] = useState([...makanan, ...minuman]);
  const [catalogOnline, setCatalogOnline] = useState(null);
  const [ordersOpen, setOrdersOpen] = useState(true);
  const menu = catalog.filter((item) => item.category && (
    active === "Makanan" ? makanan.some((food) => food.id === item.id) : minuman.some((drink) => drink.id === item.id)
  ));

  useEffect(() => {
    let activeRequest = true;
    fetch("/api/menu")
      .then(async (response) => {
        if (!response.ok) throw new Error("Katalog server belum tersedia.");
        const data = await response.json();
        if (activeRequest) {
          onPaymentConfigChange({
            paymentMode: data.paymentMode === "automatic" ? "automatic" : "manual",
            manualQrisUrl: typeof data.manualQrisUrl === "string" && data.manualQrisUrl
              ? data.manualQrisUrl
              : "/qris-manual.png",
            storeCoordinates: data.storeCoordinates,
            deliveryBaseFee: data.deliveryBaseFee,
            deliveryPerKm: data.deliveryPerKm,
          });
        }
        if (activeRequest && Array.isArray(data.items) && data.items.length) {
          setCatalog(data.items);
          setCatalogOnline(true);
          setOrdersOpen(data.ordersOpen !== false);
        }
      })
      .catch(() => {
        if (activeRequest) setCatalogOnline(false);
      });
    return () => {
      activeRequest = false;
    };
  }, [onPaymentConfigChange]);

  return (
    <section id="menu" className="bg-gradient-to-b from-[#fffdf7] via-[#fff7fb] to-[#f1fbff] py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <p className="text-center text-sm font-black tracking-[0.2em] text-[#e7007d]">PILIH FAVORITMU</p>
        <h2 className="brand-text mt-3 text-center text-3xl font-black sm:text-4xl">Menu Kedai KotaKu</h2>
        <p className="mx-auto mt-4 max-w-xl text-center text-stone-600">Makanan hangat dan minuman segar yang ada di kedai kami.</p>
        {catalogOnline === false && <p role="status" className="mx-auto mt-4 max-w-2xl rounded-xl bg-amber-50 p-3 text-center text-sm text-amber-900">Layanan pemesanan online sedang tidak tersedia. Menu tetap dapat dilihat; pesanan akan diarahkan ke WhatsApp dan perlu dikonfirmasi kasir.</p>}
        {!ordersOpen && <p role="status" className="mx-auto mt-4 max-w-2xl rounded-xl bg-stone-100 p-3 text-center text-sm text-stone-700">Pemesanan sedang ditutup oleh kedai.</p>}
        <MenuTabs active={active} setActive={setActive} />
        <MenuBook items={menu} type={active} onSelect={setSelectedMenu} />
      </div>
      <MenuModal
        key={selectedMenu?.id || "closed"}
        menu={selectedMenu}
        onClose={() => setSelectedMenu(null)}
        onAdd={(item) => {
          onAddToCart(item);
          setSelectedMenu(null);
        }}
      />
    </section>
  );
}

export default Menu;
