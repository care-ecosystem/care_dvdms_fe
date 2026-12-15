export type RepeatItem = { id: string; name: string; quantity: string };

type RepeatItems = { facilityId: string; items: RepeatItem[] };

const repeatItemsKey = (requestOrderId: string) =>
  `care_dvdms_repeat_items:${requestOrderId}`;

/** Supply request quantities are whole numbers of at least 1. */
export const toRepeatQuantity = (quantity: string | number) =>
  String(Math.max(1, Math.round(Number(quantity)) || 1));

export const stashRepeatItems = (requestOrderId: string, value: RepeatItems) =>
  sessionStorage.setItem(repeatItemsKey(requestOrderId), JSON.stringify(value));

export const readRepeatItems = (requestOrderId: string): RepeatItems | null => {
  const raw = sessionStorage.getItem(repeatItemsKey(requestOrderId));
  return raw ? (JSON.parse(raw) as RepeatItems) : null;
};

export const clearRepeatItems = (requestOrderId: string) =>
  sessionStorage.removeItem(repeatItemsKey(requestOrderId));
