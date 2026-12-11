import { ComponentType, FC, lazy, Suspense } from "react";
import { useSearch } from "@tanstack/react-router";

import PrintLoading from "@/components/PrintLoading";
import useDvdmsOrder from "@/hooks/useDvdmsOrder";

const DvdmsRequestOrderPrint = lazy(
  () => import("@/components/DvdmsRequestOrderPrint"),
);

type PrintRequestOrderProps = {
  facilityId: string;
  requestOrderId: string;
  locationId?: string;
  internal: boolean;
};

type Props = PrintRequestOrderProps & {
  __base: ComponentType<PrintRequestOrderProps>;
};

// Core's page can print on mount, so nothing renders until the choice is made.
const PrintRequestOrderDvdms: FC<Props> = ({ __base: Base, ...props }) => {
  const { facilityId, locationId, requestOrderId } = props;
  const { view } = useSearch({ strict: false }) as { view?: string };
  const {
    isPermissionsLoading,
    isLookupLoading,
    isDvdmsOrder,
    requestOrder,
    institute,
    recordOrder,
  } = useDvdmsOrder(facilityId, locationId ?? "", requestOrderId);

  if (isPermissionsLoading || isLookupLoading) return <PrintLoading />;

  const isDvdmsPrintable =
    isDvdmsOrder &&
    !!requestOrder &&
    !!institute &&
    !!recordOrder &&
    recordOrder.status !== "draft";

  if (!isDvdmsPrintable) return <Base {...props} />;

  return (
    <Suspense fallback={<PrintLoading />}>
      <DvdmsRequestOrderPrint
        facilityId={facilityId}
        instituteId={institute.id}
        order={requestOrder}
        recordOrder={recordOrder}
        view={view === "summary" ? "summary" : undefined}
        base={<Base {...props} />}
      />
    </Suspense>
  );
};

export default PrintRequestOrderDvdms;
