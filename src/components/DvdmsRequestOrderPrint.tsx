import { FC, ReactNode, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ArrowLeft, Printer } from "lucide-react";

import { apis } from "@/apis";
import { I18N_NAMESPACE } from "@/lib/constants";
import { listAllBatched } from "@/lib/listAllBatched";
import { formatQuantity } from "@/lib/utils";
import useOrderSummary, {
  summaryBalance,
  summaryState,
} from "@/hooks/useOrderSummary";
import useRecordInwardDeliveries from "@/hooks/useRecordInwardDeliveries";
import BackButton from "@/components/BackButton";
import PrintLoading from "@/components/PrintLoading";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import type { DetailRow, DetailsTableContent } from "@/print/types";
import { PdfPages } from "@/print/PdfPages";
import { useTypstPdf } from "@/print/useTypstPdf";
import { RecordOrder } from "@/types/recordOrder";
import { RequestOrder } from "@/types/requestOrder";

type DvdmsPrintProps = {
  facilityId: string;
  instituteId: string;
  order: RequestOrder;
  recordOrder: RecordOrder;
  base: ReactNode;
  view?: "summary";
};

const DvdmsPrint: FC<DvdmsPrintProps> = ({
  facilityId,
  instituteId,
  order,
  recordOrder,
  base,
  view,
}) => {
  const isSummary = view === "summary";
  const { t } = useTranslation(I18N_NAMESPACE);
  // Core's own strings live in its default namespace, not the plugin's.
  const { t: tCore } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [printedAt] = useState(() => new Date());

  const { data: facility, isError: isFacilityError } = useQuery({
    queryKey: ["dvdms_facility", facilityId],
    queryFn: () => apis.facilities.get(facilityId),
  });

  const {
    data: outwardData,
    isLoading: isOutwardLoading,
    isError: isOutwardError,
  } = useQuery({
    queryKey: ["dvdms_record_order_outward", instituteId, recordOrder.id],
    queryFn: () =>
      apis.recordOrderOutward.list(instituteId, recordOrder.id, { limit: 1 }),
  });
  const outward = outwardData?.results?.[0];
  const indentNo = outward?.eaushadhi_indent_no;

  const {
    inwardRecords,
    deliveriesByInwardId,
    isLoading: isInwardsLoading,
  } = useRecordInwardDeliveries(
    instituteId,
    isSummary ? outward?.id : undefined,
  );
  const deliveryOrderIds = [
    ...new Set(
      [...deliveriesByInwardId.values()]
        .flat()
        .map((delivery) => delivery.delivery_order.id),
    ),
  ];
  // A string, so the memoised content below stays stable across renders.
  const issueNos = inwardRecords.map((r) => r.eaushadhi_issue_no).join(", ");
  const summary = useOrderSummary(order.id, deliveryOrderIds, isSummary);

  const {
    data: supplyRequests,
    isLoading: isRequestsLoading,
    isError: isRequestsError,
  } = useQuery({
    queryKey: ["supplyRequests", order.id, "print"],
    queryFn: () =>
      listAllBatched({
        url: apis.supplyRequests.path,
        params: { order: order.id, ordering: "-created_date" },
        fetchFirstPage: apis.supplyRequests.list,
        getKey: (item) => item.id,
      }),
    enabled: !isSummary,
  });

  const {
    data: recordItems,
    isLoading: isItemsLoading,
    isError: isItemsError,
  } = useQuery({
    queryKey: ["dvdms_record_item_orders_print", instituteId, recordOrder.id],
    queryFn: () =>
      listAllBatched({
        url: apis.item.path(instituteId, recordOrder.id),
        params: { ordering: "-created_date" },
        fetchFirstPage: (params) =>
          apis.item.list(instituteId, recordOrder.id, params),
        getKey: (item) => item.id,
      }),
    enabled: !isSummary,
  });

  const title = `${isSummary ? t("dvdms_order_summary") : tCore("request_order")} - ${order.name}`;
  const isReady = isSummary
    ? summary.isReady && !isInwardsLoading && !isOutwardLoading
    : !!supplyRequests && !!recordItems && !isOutwardLoading;

  const requestedStates = summary.rows
    .map(summaryState)
    .filter((state) => state !== "not_requested");
  // Item-level state; an order with nothing requested keeps its own status.
  const statusLabel =
    isSummary && requestedStates.length > 0
      ? t(
          requestedStates.every((state) => state === "fully_received")
            ? "fully_received"
            : requestedStates.every((state) => state === "not_received")
              ? "not_received"
              : "partially_received",
        )
      : tCore(String(order.status));

  const content = useMemo<DetailsTableContent | undefined>(() => {
    if (!isSummary && (!supplyRequests || !recordItems)) return;
    const drugBySupplyRequestId = new Map(
      (recordItems ?? []).map((item) => [item.supply_request.id, item.drug]),
    );
    const left: DetailRow[] = [
      { label: t("deliver_to"), value: order.destination.name },
      ...(order.origin
        ? [{ label: t("origin"), value: order.origin.name }]
        : []),
      ...(order.supplier
        ? [{ label: t("supplier"), value: order.supplier.name }]
        : []),
      {
        label: t("store_name"),
        value: recordOrder.institute_store?.eaushadhi_store_name ?? "-",
      },
      {
        label: t("warehouse"),
        value: recordOrder.institute_supplier?.eaushadhi_warehouse_name ?? "-",
      },
    ];
    const right: DetailRow[] = [
      { label: tCore("date"), value: format(printedAt, "dd MMM yyyy, EEEE") },
      { label: t("status"), value: statusLabel },
      ...(recordOrder.care_indent_no
        ? [{ label: t("care_indent_no"), value: recordOrder.care_indent_no }]
        : []),
      ...(indentNo
        ? [{ label: t("eaushadhi_indent_no"), value: indentNo }]
        : []),
      ...(isSummary
        ? [
            {
              label: t("issue_no"),
              value: issueNos,
            },
          ].filter((row) => row.value)
        : []),
    ];
    return {
      heading: isSummary ? t("dvdms_order_summary") : tCore("request_order"),
      patient: null,
      patient_label: "",
      details: { left, right },
      title: order.name ?? null,
      note: order.note || null,
      table_title: isSummary ? t("order_summary") : t("requested_items"),
      table: isSummary
        ? {
            header: [
              t("product"),
              t("requested_qty"),
              t("received_qty"),
              t("remaining_qty"),
              t("status"),
            ],
            widths: [3, null, null, null, null],
            rows: summary.rows.map((row) => [
              row.name,
              row.requested == null ? "-" : formatQuantity(row.requested),
              formatQuantity(row.received),
              row.requested == null ? "-" : formatQuantity(summaryBalance(row)),
              t(summaryState(row)),
            ]),
          }
        : {
            header: [
              t("product"),
              tCore("quantity"),
              t("status"),
              t("dvdms_drug"),
              t("drug_id"),
            ],
            widths: [2, null, null, 2, null],
            rows: (supplyRequests ?? []).map((item) => {
              const drug = drugBySupplyRequestId.get(item.id);
              return [
                item.item.name || "-",
                formatQuantity(item.quantity),
                item.status ? tCore(item.status) : "-",
                drug?.name ?? "-",
                drug?.id ?? "-",
              ];
            }),
          },
      footer: {
        left: tCore("computer_generated_document"),
        right: `${tCore("generated_on")} ${format(printedAt, "PPP 'at' p")}`,
      },
    };
  }, [
    isSummary,
    statusLabel,
    summary.rows,
    issueNos,
    supplyRequests,
    recordItems,
    indentNo,
    order,
    recordOrder,
    t,
    tCore,
    printedAt,
  ]);

  const { url, error, isLoading } = useTypstPdf({
    facility,
    title,
    pageLabel: tCore("page_x_of_y", { current: "{current}", total: "{total}" }),
    content: isReady ? content : undefined,
  });

  // A sheet missing items or drugs would print as if it were complete.
  if (
    isFacilityError ||
    isOutwardError ||
    isRequestsError ||
    isItemsError ||
    summary.isError ||
    error
  )
    return base;
  if (
    isRequestsLoading ||
    isItemsLoading ||
    summary.isLoading ||
    isInwardsLoading ||
    isLoading
  )
    return <PrintLoading />;

  const print = () => {
    frameRef.current?.contentWindow?.focus();
    frameRef.current?.contentWindow?.print();
  };

  return (
    <div className="care-dvdms-container min-w-0">
      <div className="sticky top-0 z-20 -mx-4 flex items-center gap-4 bg-soft-background px-4 py-4 md:-mx-6 md:px-6">
        <BackButton variant="outline" data-shortcut-id="cancel-action">
          <ArrowLeft />
          {tCore("back")}
          <Kbd>ESC</Kbd>
        </BackButton>
        <Button
          variant="primary"
          className="ml-auto"
          disabled={!url}
          onClick={print}
          data-shortcut-id="print-button"
        >
          <Printer />
          {tCore("print")}
          <Kbd variant="primary">P</Kbd>
        </Button>
      </div>
      <h2 className="text-xl font-semibold text-gray-950">{title}</h2>
      <div className="mx-auto my-4 w-full max-w-[56rem] sm:my-8">
        {url && <PdfPages url={url} />}
        <iframe
          ref={frameRef}
          src={url}
          title={title}
          aria-hidden="true"
          tabIndex={-1}
          // Chrome doesn't load PDFs in display:none frames.
          className="pointer-events-none fixed bottom-0 right-0 size-px opacity-0"
        />
      </div>
    </div>
  );
};

export default DvdmsPrint;
