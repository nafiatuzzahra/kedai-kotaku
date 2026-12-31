export function calculateDistanceKm(origin, destination) {
  if (!origin || !destination) return null;

  const toRadians = (degrees) => degrees * Math.PI / 180;
  const earthRadiusKm = 6371;
  const latitudeDistance = toRadians(destination.latitude - origin.latitude);
  const longitudeDistance = toRadians(destination.longitude - origin.longitude);
  const latitudeOrigin = toRadians(origin.latitude);
  const latitudeDestination = toRadians(destination.latitude);
  const haversine = Math.sin(latitudeDistance / 2) ** 2
    + Math.cos(latitudeOrigin) * Math.cos(latitudeDestination) * Math.sin(longitudeDistance / 2) ** 2;

  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function calculateDeliveryFee(distanceKm, baseFee = 2_000, perKm = 2_000) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return null;
  const roundedDistance = Math.ceil(distanceKm);
  return Number(baseFee) + roundedDistance * Number(perKm);
}
