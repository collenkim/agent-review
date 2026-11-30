export function cancel(order, user) {
  if (order.status !== "open") return false;
  order.status = "cancelled";
  return true;
}
