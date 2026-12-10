import { FC, ReactNode, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ArrowLeft, Printer } from "lucide-react";

import { apis } from "@/apis";
import { I18N_NAMESPACE, LIST_FETCH_LIMIT } from "@/lib/constants";
import { formatQuantity, listAll } from "@/lib/utils";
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
};

const DvdmsPrint: FC<DvdmsPrintProps> = ({
  facilityId,
  instituteId,
  order,
  recordOrder,
  base,
}) => {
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
  const indentNo = outwardData?.results?.[0]?.eaushadhi_indent_no;

  const {
    data: supplyRequests,
    isLoading: isRequestsLoading,
    isError: isRequestsError,
  } = useQuery({
    queryKey: ["supplyRequests", order.id, "print"],
    queryFn: () =>
      listAll((offset) =>
        apis.supplyRequests.list({
          order: order.id,
          ordering: "-created_date",
          limit: LIST_FETCH_LIMIT,
          offset,
        }),
      ),
  });

  const {
    data: recordItems,
    isLoading: isItemsLoading,
    isError: isItemsError,
  } = useQuery({
    queryKey: ["dvdms_record_item_orders_print", instituteId, recordOrder.id],
    queryFn: () =>
      listAll((offset) =>
        apis.item.list(instituteId, recordOrder.id, {
          limit: LIST_FETCH_LIMIT,
          offset,
        }),
      ),
  });

  const title = `${tCore("request_order")} - ${order.name}`;
  const isReady = !!supplyRequests && !!recordItems && !isOutwardLoading;

  const content = useMemo<DetailsTableContent | undefined>(() => {
    if (!supplyRequests || !recordItems) return;
    const drugBySupplyRequestId = new Map(
      recordItems.map((item) => [item.supply_request.id, item.drug]),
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
      { label: t("status"), value: tCore(String(order.status)) },
      ...(recordOrder.care_indent_no
        ? [{ label: t("care_indent_no"), value: recordOrder.care_indent_no }]
        : []),
      ...(indentNo
        ? [{ label: t("eaushadhi_indent_no"), value: indentNo }]
        : []),
    ];
    return {
      heading: tCore("request_order"),
      patient: null,
      patient_label: "",
      details: { left, right },
      title: order.name ?? null,
      note: order.note || null,
      table_title: t("requested_items"),
      table: {
        header: [
          t("product"),
          tCore("quantity"),
          t("status"),
          t("dvdms_drug"),
          t("drug_id"),
        ],
        widths: [2, null, null, 2, null],
        rows: supplyRequests.map((item) => {
          const drug = drugBySupplyRequestId.get(item.id);
          return [
            item.item.name || "-",
            `${formatQuantity(item.quantity)} ${item.item.base_unit?.display ?? ""}`.trim(),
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
    error
  )
    return base;
  if (isRequestsLoading || isItemsLoading || isLoading) return <PrintLoading />;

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
