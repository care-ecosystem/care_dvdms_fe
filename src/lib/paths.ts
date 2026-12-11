/**
 * Base path for every DVDMS page.
 */
export const dvdmsBasePath = (facilityId: string, locationId: string) =>
  `/facility/${facilityId}/dvdms/locations/${locationId}`;

/**
 * A CARE external outgoing order, which lives under the order's destination
 * location — always the DVDMS store location on these pages.
 */
export const careExternalOrderPath = (
  facilityId: string,
  locationId: string,
  requestOrderId: string,
) =>
  `/facility/${facilityId}/locations/${locationId}/inventory/external/orders/outgoing/${requestOrderId}`;

/**
 * Core's print view of the same external order. The plugin overrides it
 * (`PrintRequestOrderDvdms`) to add DVDMS data for a DVDMS order; with
 * `view=summary` it prints the order summary instead of the order details.
 */
export const careExternalOrderPrintPath = (
  facilityId: string,
  locationId: string,
  requestOrderId: string,
  view?: "summary",
) =>
  `/facility/${facilityId}/locations/${locationId}/inventory/external/orders/outgoing/${requestOrderId}/print${view ? `?view=${view}` : ""}`;

export const dvdmsRecordPath = (
  facilityId: string,
  locationId: string,
  requestOrderId: string,
  recordOrderId: string,
) =>
  `${dvdmsBasePath(facilityId, locationId)}/orders/${requestOrderId}/records/${recordOrderId}`;
