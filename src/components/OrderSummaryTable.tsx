import { FC } from "react";
import { useTranslation } from "react-i18next";
import { Box } from "lucide-react";

import { I18N_NAMESPACE } from "@/lib/constants";
import useOrderSummary, {
  summaryBalance,
  summaryState,
} from "@/hooks/useOrderSummary";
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

type OrderSummaryTableProps = {
  requestOrderId: string;
  deliveryOrderIds: string[];
  isDeliveryOrdersLoading?: boolean;
};

const STATE_VARIANTS = {
  not_requested: "secondary",
  fully_received: "green",
  partially_received: "yellow",
  not_received: "secondary",
} as const;

const OrderSummaryTable: FC<OrderSummaryTableProps> = ({
  requestOrderId,
  deliveryOrderIds,
  isDeliveryOrdersLoading = false,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const { rows, isLoading } = useOrderSummary(requestOrderId, deliveryOrderIds);

  if (isLoading || isDeliveryOrdersLoading) {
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
          const state = summaryState(row);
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
                {row.requested == null ? "—" : summaryBalance(row)}
              </TableCell>
              <TableCell>
                <Badge variant={STATE_VARIANTS[state]}>{t(state)}</Badge>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
};

export default OrderSummaryTable;
