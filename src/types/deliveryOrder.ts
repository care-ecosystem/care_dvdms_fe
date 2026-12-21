export enum DeliveryOrderStatus {
  draft = "draft",
  pending = "pending",
  completed = "completed",
  abandoned = "abandoned",
  entered_in_error = "entered_in_error",
}

export interface DeliveryOrderCreatePayload {
  status: DeliveryOrderStatus;
  name: string;
  note?: string;
  supplier?: string;
  origin?: string;
  destination: string;
  extensions: Record<string, unknown>;
}

export interface DeliveryOrderUpdatePayload {
  status: DeliveryOrderStatus;
  name: string;
  note?: string;
  extensions: Record<string, unknown>;
}

export interface DeliveryOrderRetrieve {
  id: string;
  status: DeliveryOrderStatus;
  name: string;
  note?: string;
  extensions?: Record<string, unknown>;
  created_date: string;
}

/**
 * An order in these states is settled: core allows only a cancellation out of
 * `completed`, and refuses any status change out of the other two.
 */
export const FINALISED_DELIVERY_ORDER_STATUSES: DeliveryOrderStatus[] = [
  DeliveryOrderStatus.completed,
  DeliveryOrderStatus.abandoned,
  DeliveryOrderStatus.entered_in_error,
];
