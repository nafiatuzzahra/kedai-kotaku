import { useEffect, useState } from "react";
import { MapContainer, TileLayer, CircleMarker, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";

const defaultCenter = [-7.362, 109.9];

function MapClickHandler({ onSelect }) {
  useMapEvents({
    click(event) {
      onSelect({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    },
  });
  return null;
}

function RecenterMap({ center }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center);
  }, [map, center]);
  return null;
}

function DeliveryLocationPicker({ value, onChange, storeCoordinates }) {
  const mapStoreCoordinates = storeCoordinates
    ? [storeCoordinates.latitude, storeCoordinates.longitude]
    : defaultCenter;
  const [center, setCenter] = useState(mapStoreCoordinates);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      setError("Browser ini tidak mendukung akses lokasi.");
      return;
    }
    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const point = { latitude: coords.latitude, longitude: coords.longitude };
        onChange(point);
        setCenter([point.latitude, point.longitude]);
        setLocating(false);
      },
      () => {
        setError("Lokasi tidak dapat diakses. Izinkan akses lokasi atau pilih titik di peta.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={useCurrentLocation}
        disabled={locating}
        className="w-full rounded-lg border border-[#8136be] px-3 py-2 text-sm font-bold text-[#8136be] disabled:opacity-60"
      >
        {locating ? "Mencari lokasi..." : "Gunakan lokasi saya"}
      </button>
      <div className="h-64 overflow-hidden rounded-lg border border-stone-300">
        <MapContainer center={center} zoom={15} scrollWheelZoom className="h-full w-full">
          <RecenterMap center={center} />
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapClickHandler onSelect={onChange} />
          <CircleMarker
            center={mapStoreCoordinates}
            radius={8}
            pathOptions={{ color: "#fff", weight: 3, fillColor: "#8136be", fillOpacity: 1 }}
          />
          {value && (
            <CircleMarker
              center={[value.latitude, value.longitude]}
              radius={10}
              pathOptions={{ color: "#fff", weight: 3, fillColor: "#e7007d", fillOpacity: 1 }}
            />
          )}
        </MapContainer>
      </div>
      <p className="text-xs text-stone-600">
        {value
          ? `Titik dipilih: ${value.latitude.toFixed(6)}, ${value.longitude.toFixed(6)}`
          : "Ketuk peta untuk menandai titik lokasi pengantaran."}
      </p>
      {error && <p role="alert" className="text-xs font-semibold text-red-700">{error}</p>}
    </div>
  );
}

export default DeliveryLocationPicker;
