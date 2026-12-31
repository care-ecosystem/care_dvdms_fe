import { useNavigate } from "@/lib/navigation";
import { FC, useState } from "react";
import { useTranslation } from "react-i18next";
import { Eye, PackageIcon } from "lucide-react";

import { I18N_NAMESPACE, REPEAT_ORDER_ENABLED } from "@/lib/constants";
import { careExternalOrderPath, dvdmsRecordPath } from "@/lib/paths";
import { formatDate, formatUserName } from "@/lib/utils";
import { TableSkeleton } from "@/components/SkeletonLoading";
import DvdmsIssueStatusBadge from "@/components/DvdmsIssueStatusBadge";
import RepeatOrderMenu from "@/components/RepeatOrderMenu";
import { RepeatOrderById } from "@/components/RepeatOrderDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  REQUEST_ORDER_PRIORITY_VARIANTS,
  REQUEST_ORDER_STATUS_VARIANTS,
} from "@/types/requestOrder";
import {
  RecordOrder,
  RecordOrderOutward,
  RecordOrderOutwardStatus,
  showsDvdmsIndentStatus,
} from "@/types/recordOrder";

type RecordOrderTableProps = {
  facilityId: string;
  locationId: string;
  orders: RecordOrder[];
  isLoading: boolean;
  emptyMessage: string;
  showIndentNo?: boolean;
  outwardByOrderId?: Record<string, RecordOrderOutward>;
  skeletonCount?: number;
};

/**
 * Table of DVDMS record orders, with a "Repeat order" menu on each row when
 * {@link REPEAT_ORDER_ENABLED} is on.
 *
 * @param facilityId - Facility the orders belong to.
 * @param locationId - Location used for row links and repeating an order.
 * @param orders - Record orders to list.
 * @param isLoading - Shows a skeleton instead of rows.
 * @param emptyMessage - Shown when there are no orders.
 * @param showIndentNo - Adds the DVDMS indent number column.
 * @param outwardByOrderId - Outward record per order id, for the status column.
 * @param skeletonCount - Skeleton rows while loading; defaults to 5.
 *
 * @example
 * <RecordOrderTable facilityId={f} locationId={l} orders={orders} isLoading={isLoading} emptyMessage={t("no_orders")} />
 */
const RecordOrderTable: FC<RecordOrderTableProps> = ({
  facilityId,
  locationId,
  orders,
  isLoading,
  emptyMessage,
  showIndentNo = false,
  outwardByOrderId = {},
  skeletonCount = 5,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const navigate = useNavigate();
  const [orderIdToRepeat, setOrderIdToRepeat] = useState<string | null>(null);

  const handleViewDetails = (order: RecordOrder) => {
    navigate(
      order.id
        ? dvdmsRecordPath(facilityId, locationId, order.order.id, order.id)
        : careExternalOrderPath(facilityId, locationId, order.order.id),
    );
  };

  if (isLoading) {
    return <TableSkeleton count={skeletonCount} />;
  }

  if (orders.length === 0) {
    return (
      <EmptyState
        title={emptyMessage}
        icon={<PackageIcon className="text-primary size-6" />}
      />
    );
  }

  return (
    <>
      <Table columnBorders>
        <TableHeader>
          <TableRow>
            <TableHead>{t("name")}</TableHead>
            {showIndentNo && <TableHead>{t("eaushadhi_indent_no")}</TableHead>}
            <TableHead>{t("status")}</TableHead>
            <TableHead>{t("priority")}</TableHead>
            <TableHead>{t("created_by")}</TableHead>
            <TableHead className="w-44">{t("actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {orders.map((order) => {
            const outward = outwardByOrderId[order.id];
            const displayStatus =
              order.status === "approved" &&
              (outward?.status === RecordOrderOutwardStatus.created ||
                outward?.status === RecordOrderOutwardStatus.submitted)
                ? outward.status
                : order.status;
            return (
              <TableRow key={order.id || order.order.id}>
                <TableCell className="font-semibold">{order.name}</TableCell>
                {showIndentNo && (
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="font-medium text-gray-900">
                        {outward?.eaushadhi_indent_no ?? "—"}
                      </span>
                      {order.care_indent_no && (
                        <span className="text-xs text-gray-500">
                          {t("care_indent_no")}: {order.care_indent_no}
                        </span>
                      )}
                    </div>
                  </TableCell>
                )}
                <TableCell>
                  {showsDvdmsIndentStatus(order.status) &&
                  outward?.eaushadhi_indent_status ? (
                    <DvdmsIssueStatusBadge
                      status={outward.eaushadhi_indent_status}
                    />
                  ) : (
                    <Badge
                      variant={
                        REQUEST_ORDER_STATUS_VARIANTS[displayStatus] ??
                        "secondary"
                      }
                    >
                      {t(displayStatus)}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      REQUEST_ORDER_PRIORITY_VARIANTS[order.order.priority] ??
                      "secondary"
                    }
                  >
                    {t(order.order.priority)}
                  </Badge>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-medium">
                      {formatUserName(order.created_by)}
                    </span>
                    <span className="text-xs text-gray-500">
                      {formatDate(order.created_date)}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      className="shadow-sm font-semibold text-gray-950"
                      onClick={() => handleViewDetails(order)}
                    >
                      <Eye />
                      {t("see_details")}
                    </Button>
                    {REPEAT_ORDER_ENABLED && (
                      <RepeatOrderMenu
                        onRepeat={() => setOrderIdToRepeat(order.order.id)}
                      />
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {REPEAT_ORDER_ENABLED && orderIdToRepeat && (
        <RepeatOrderById
          key={orderIdToRepeat}
          orderId={orderIdToRepeat}
          facilityId={facilityId}
          locationId={locationId}
          onClose={() => setOrderIdToRepeat(null)}
        />
      )}
    </>
  );
};

export default RecordOrderTable;
