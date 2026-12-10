import { useQuery } from "@tanstack/react-query";

import { apis } from "@/apis";
import { LIST_FETCH_LIMIT } from "@/lib/constants";
import useDvdmsLocation from "@/hooks/useDvdmsLocation";
import useDvdmsPermissions from "@/hooks/useDvdmsPermissions";

/**
 * Whether a core request order is being supplied through DVDMS, for the core
 * pages the plugin overrides. Decided from data, not the URL. Without `canUse`
 * the DVDMS lookups would only be denied, so they are skipped.
 */
export default function useDvdmsOrder(
  facilityId: string,
  locationId: string,
  requestOrderId: string,
) {
  const {
    canUse,
    canManage,
    isLoading: isPermissionsLoading,
    isError: isPermissionsError,
  } = useDvdmsPermissions(facilityId);

  // Core's query key, shared with the core page.
  const {
    data: requestOrder,
    isLoading: isOrderLoading,
    isError: isOrderError,
  } = useQuery({
    queryKey: ["requestOrders", requestOrderId],
    queryFn: () => apis.requestOrders.retrieve(facilityId, requestOrderId),
  });

  const {
    institute,
    locationId: storeLocationId,
    isLoading: isLocationLoading,
    isError: isStoresError,
  } = useDvdmsLocation(facilityId, locationId, canUse);

  const {
    data: supplierMappings,
    isLoading: isSuppliersLoading,
    isError: isSuppliersError,
  } = useQuery({
    queryKey: ["dvdms_supplier_mappings", institute?.id],
    queryFn: () => apis.supplierMappings.list(institute!.id),
    enabled: canUse && !!institute?.id,
  });

  const {
    data: recordOrdersData,
    isLoading: isRecordOrdersLoading,
    isError: isRecordOrdersError,
  } = useQuery({
    queryKey: ["dvdms_record_order_status", institute?.id, requestOrderId],
    queryFn: () =>
      apis.recordOrders.list(institute!.id, {
        order: requestOrderId,
        limit: LIST_FETCH_LIMIT,
        ordering: "-created_date",
      }),
    enabled: canUse && !!institute?.id,
  });

  // The core routes carry no recordOrderId, so use the latest record order.
  const recordOrder = recordOrdersData?.results?.[0];

  const supplierId = requestOrder?.supplier?.id;
  const isMappedOrder =
    storeLocationId === locationId &&
    !!supplierId &&
    !!supplierMappings?.results.some(
      (item) => item.supplier?.id === supplierId,
    );

  const isLookupLoading =
    isOrderLoading ||
    isLocationLoading ||
    isSuppliersLoading ||
    isRecordOrdersLoading;
  const isLookupError =
    isOrderError || isStoresError || isSuppliersError || isRecordOrdersError;

  return {
    canManage,
    isPermissionsLoading,
    isPermissionsError,
    requestOrder,
    institute,
    recordOrder,
    recordOrdersLoaded: !!recordOrdersData,
    isDvdmsOrder: canUse && (!!recordOrder || isMappedOrder),
    isLookupLoading,
    // Until the lookups settle, or if one fails, the order may still be a DVDMS one.
    isUnverified: isLookupLoading || isLookupError,
  };
}
