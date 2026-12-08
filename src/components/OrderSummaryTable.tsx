import { FC, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Box } from "lucide-react";

import { apis } from "@/apis";
import { I18N_NAMESPACE, LIST_FETCH_LIMIT } from "@/lib/constants";
import { toQuantity } from "@/lib/utils";
import { TableSkeleton } from "@/components/SkeletonLoading";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  SupplyDeliveryListItem,
  VOID_SUPPLY_DELIVERY_STATUSES,
} from "@/types/supplyDelivery";

type OrderSummaryTableProps = {
  requestOrderId: string;
  deliveryOrderIds: string[];
  isDeliveryOrdersLoading?: boolean;
};

const listAll = async <T,>(
  fetchPage: (offset: number) => Promise<{ count: number; results: T[] }>,
) => {
  const rows: T[] = [];
  for (let offset = 0; ; offset += LIST_FETCH_LIMIT) {
    const page = await fetchPage(offset);
    rows.push(...page.results);
    if (page.results.length === 0 || rows.length >= page.count) break;
  }
  return rows;
};

const listAllSupplyDeliveries = (orderId: string) =>
  listAll((offset) =>
    apis.supplyDeliveries.list({
      order: orderId,
      limit: LIST_FETCH_LIMIT,
      offset,
    }),
  );

type SummaryRow = {
  key: string;
  name: string;
  requested?: number;
  received: number;
};

/** Deliveries that were abandoned or entered in error never arrived. */
const countsAsReceived = (delivery: SupplyDeliveryListItem) =>
  !VOID_SUPPLY_DELIVERY_STATUSES.includes(delivery.status);

/**
 * What the order asked for against what has actually come in, per item.
 *
 * The requested side is the order's supply requests; the received side is the
 * supply deliveries raised against them. A delivery with no supply request —
 * something DVDMS sent that was never ordered — still gets a row, with no
 * requested quantity.
 */
const OrderSummaryTable: FC<OrderSummaryTableProps> = ({
  requestOrderId,
  deliveryOrderIds,
  isDeliveryOrdersLoading = false,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);

  const { data: supplyRequests, isLoading: isLoadingRequests } = useQuery({
    queryKey: ["supplyRequests", requestOrderId, "order-summary"],
    queryFn: () =>
      listAll((offset) =>
        apis.supplyRequests.list({
          order: requestOrderId,
          limit: LIST_FETCH_LIMIT,
          offset,
        }),
      ),
  });

  const { data: deliveries, isLoading: isLoadingDeliveries } = useQuery({
    queryKey: ["supplyDeliveries", deliveryOrderIds],
    queryFn: async () =>
      (await Promise.all(deliveryOrderIds.map(listAllSupplyDeliveries))).flat(),
    enabled: deliveryOrderIds.length > 0,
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

  if (isLoadingRequests || isLoadingDeliveries || isDeliveryOrdersLoading) {
    return <TableSkeleton count={3} />;
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<Box className="text-primary size-5" />}
        title={t("no_items_found")}
      />
    );
  }

  return (
    <Table columnBorders>
      <TableHeader>
        <TableRow>
          <TableHead className="min-w-[210px]">
            {t("product_knowledge")}
          </TableHead>
          <TableHead className="text-right">
            {t("requested_quantity")}
          </TableHead>
          <TableHead className="text-right">
            {t("available_quantity")}
          </TableHead>
          <TableHead className="text-right">
            {t("remaining_quantity_to_fulfill")}
          </TableHead>
          <TableHead>{t("status")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const balance =
            row.requested != null
              ? Math.max(0, row.requested - row.received)
              : 0;
          const isUnrequested = row.requested == null;
          const isComplete =
            !isUnrequested && row.received >= (row.requested ?? 0);
          const isStarted = row.received > 0;

          return (
            <TableRow key={row.key}>
              <TableCell>{row.name}</TableCell>
              <TableCell className="text-right tabular-nums">
                {row.requested ?? "—"}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {row.received}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {isUnrequested ? "—" : balance}
              </TableCell>
              <TableCell>
                <Badge
                  variant={
                    isUnrequested
                      ? "secondary"
                      : isComplete
                        ? "green"
                        : isStarted
                          ? "yellow"
                          : "secondary"
                  }
                >
                  {isUnrequested
                    ? t("not_requested")
                    : isComplete
                      ? t("fully_received")
                      : isStarted
                        ? t("partially_received")
                        : t("not_received")}
                </Badge>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
};

export default OrderSummaryTable;
