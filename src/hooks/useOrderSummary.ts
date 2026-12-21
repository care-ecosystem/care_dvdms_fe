import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { apis } from "@/apis";
import { listAllBatched } from "@/lib/listAllBatched";
import { toQuantity } from "@/lib/utils";
import {
  SupplyDeliveryListItem,
  VOID_SUPPLY_DELIVERY_STATUSES,
} from "@/types/supplyDelivery";

const listAllSupplyDeliveries = (orderId: string) =>
  listAllBatched({
    url: apis.supplyDeliveries.path,
    params: { order: orderId, ordering: "-created_date" },
    fetchFirstPage: apis.supplyDeliveries.list,
    getKey: (delivery) => delivery.id,
  });

export type SummaryRow = {
  key: string;
  name: string;
  requested?: number;
  received: number;
};

/** Deliveries that were abandoned or entered in error never arrived. */
const countsAsReceived = (delivery: SupplyDeliveryListItem) =>
  !VOID_SUPPLY_DELIVERY_STATUSES.includes(delivery.status);

export const summaryBalance = (row: SummaryRow) =>
  row.requested != null ? Math.max(0, row.requested - row.received) : 0;

export type SummaryState =
  "not_requested" | "fully_received" | "partially_received" | "not_received";

export const summaryState = (row: SummaryRow): SummaryState =>
  row.requested == null
    ? "not_requested"
    : row.received >= row.requested
      ? "fully_received"
      : row.received > 0
        ? "partially_received"
        : "not_received";

/**
 * What the order asked for against what has actually come in, per item.
 *
 * The requested side is the order's supply requests; the received side is the
 * supply deliveries raised against them. A delivery with no supply request —
 * something DVDMS sent that was never ordered — still gets a row, with no
 * requested quantity.
 */
export default function useOrderSummary(
  requestOrderId: string,
  deliveryOrderIds: string[],
  enabled = true,
) {
  const {
    data: supplyRequests,
    isLoading: isLoadingRequests,
    isError: isRequestsError,
  } = useQuery({
    queryKey: ["supplyRequests", requestOrderId, "order-summary"],
    queryFn: () =>
      listAllBatched({
        url: apis.supplyRequests.path,
        params: { order: requestOrderId, ordering: "-created_date" },
        fetchFirstPage: apis.supplyRequests.list,
        getKey: (item) => item.id,
      }),
    enabled,
  });

  const {
    data: deliveries,
    isLoading: isLoadingDeliveries,
    isError: isDeliveriesError,
  } = useQuery({
    queryKey: ["supplyDeliveries", deliveryOrderIds],
    queryFn: async () =>
      (await Promise.all(deliveryOrderIds.map(listAllSupplyDeliveries))).flat(),
    enabled: enabled && deliveryOrderIds.length > 0,
  });

  const rows = useMemo<SummaryRow[]>(() => {
    const byRequestId = new Map<string, SummaryRow>(
      (supplyRequests ?? []).map((supplyRequest) => [
        supplyRequest.id,
        {
          key: supplyRequest.id,
          name: supplyRequest.item?.name ?? "—",
          requested: toQuantity(supplyRequest.quantity),
          received: 0,
        },
      ]),
    );
    const unrequested: SummaryRow[] = [];

    for (const delivery of deliveries ?? []) {
      if (!countsAsReceived(delivery)) continue;

      const quantity = toQuantity(delivery.supplied_item_quantity);
      const row = delivery.supply_request?.id
        ? byRequestId.get(delivery.supply_request.id)
        : undefined;

      if (row) {
        row.received += quantity;
        continue;
      }

      unrequested.push({
        key: delivery.id,
        name:
          delivery.supplied_item?.product_knowledge?.name ??
          delivery.supply_request?.item?.name ??
          "—",
        received: quantity,
      });
    }

    return [...byRequestId.values(), ...unrequested];
  }, [supplyRequests, deliveries]);

  return {
    rows,
    isLoading: isLoadingRequests || isLoadingDeliveries,
    isError: isRequestsError || isDeliveriesError,
    isReady: !!supplyRequests && (!deliveryOrderIds.length || !!deliveries),
  };
}
