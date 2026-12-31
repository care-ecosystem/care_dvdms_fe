export const I18N_NAMESPACE = "care_dvdms";
export const PLUGIN_SLUG = "care_dvdms_fe";

export const LIST_FETCH_LIMIT = 20;
export const LIST_ALL_PAGE_SIZE = 100;

export const MAX_REQUESTS_PER_BATCH = 20;

export const MAX_REQUESTS_PER_SUPER_BATCH = 20;

export const MAX_DATAPOINTS_PER_UPSERT = 100;

export const ACKNOWLEDGEMENT_POLL_INTERVAL_MS = 5_000;

export const REQUEST_ORDER_STATUS_POLL_INTERVAL_MS = 5_000;

/**
 * DVDMS lookups are master data the backend already caches, so the UI holds
 * them for a working day rather than refetching them per page.
 */
export const DVDMS_LOOKUP_STALE_TIME_MS = 12 * 60 * 60 * 1_000;

export const DVDMS_SCHEMA_VERSION = "1";

/**
 * Turns the "Repeat order" button off everywhere. It gates both entry points —
 * the menu on the DVDMS record order rows and the `RequestOrderTable` override
 * that adds the same menu to core's external outgoing list — along with the
 * `AddItemsForm` override, which only exists to edit the items a repeated
 * order starts with. Set it back to `true` to bring the feature back.
 */
export const REPEAT_ORDER_ENABLED = false;

export const DISCARDED_RECORD_ORDER_STATUSES: string[] = [
  "entered_in_error",
  "abandoned",
];

export const TERMINAL_RECORD_ORDER_STATUSES: string[] = [
  "completed",
  "rejected",
  ...DISCARDED_RECORD_ORDER_STATUSES,
];

export const DEFAULT_RECORD_ORDER_NAME = "{order_name}";
export const DEFAULT_DELIVERY_ORDER_NAME = "{order_name}";
export const DEFAULT_DELIVERY_ORDER_NOTE = "";
