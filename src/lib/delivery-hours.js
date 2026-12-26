export const deliveryHours = Object.freeze({
  opensAt: "09:00",
  closesAt: "17:00",
  timeZone: "Asia/Jakarta",
});

export function isDeliveryAvailableAt(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: deliveryHours.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour").value);
  const minute = Number(parts.find((part) => part.type === "minute").value);
  const minutesSinceMidnight = hour * 60 + minute;
  const opensAtMinutes = Number(deliveryHours.opensAt.slice(0, 2)) * 60
    + Number(deliveryHours.opensAt.slice(3, 5));
  const closesAtMinutes = Number(deliveryHours.closesAt.slice(0, 2)) * 60
    + Number(deliveryHours.closesAt.slice(3, 5));

  return minutesSinceMidnight >= opensAtMinutes && minutesSinceMidnight < closesAtMinutes;
}
