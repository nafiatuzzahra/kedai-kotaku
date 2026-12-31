const settings = {
  storeName: "Kedai KotaKu",

  whatsapp: "6285165932721",

  whatsappBackup: "6281227609697",

  address: "Jl. Argopeni No.30 Wonosobo",

  open: "08:00",

  close: "20:00",

  deliveryLocations: [
    { id: "arah kota", label: "Kota", fee: 5000 },
    { id: "arah unsiq", label: "Unsiq", fee: 5000 },
  ],
  storeCoordinates: { latitude: -7.362, longitude: 109.9 },
  deliveryBaseFee: 2000,
  deliveryPerKm: 2000,
  minimumDeliveryItems: 3,
  serviceFee: 1000,
};

export default settings;
