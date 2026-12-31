import { useQuery } from "@tanstack/react-query";

import { apis } from "@/apis";
import { HttpMethod, PaginatedResponse } from "@/apis/types";
import { LIST_ALL_PAGE_SIZE } from "@/lib/constants";
import { listAllBatched } from "@/lib/listAllBatched";
import {
  RecordDelivery,
  RecordDeliveryStatus,
  RecordInward,
} from "@/types/recordOrder";

const listAllRecordInwards = (instituteId: string, outwardId: string) =>
  listAllBatched({
    url: apis.recordInwards.listPath(instituteId),
    params: { outward_record: outwardId, ordering: "-created_date" },
    fetchFirstPage: (params) => apis.recordInwards.list(instituteId, params),
    getKey: (record) => record.id,
  });

/**
 * Every DVDMS issue raised against the order has been received and
 * acknowledged — what "the delivery is complete" means on this side, and the
 * condition for the order to be marked completed in CARE.
 *
 * Shared so the DVDMS record order page and the lock the plugin puts on core's
 * own "mark as completed" cannot drift apart.
 */
export const areAllIssuesDelivered = (
  inwardRecords: RecordInward[],
  deliveriesByInwardId: Map<string, RecordDelivery[]>,
) =>
  inwardRecords.length > 0 &&
  inwardRecords.every((issue) => {
    const deliveries = deliveriesByInwardId.get(issue.id) ?? [];
    return (
      deliveries.length > 0 &&
      deliveries.every(
        (delivery) => delivery.status === RecordDeliveryStatus.acknowledged,
      )
    );
  });

type UseRecordInwardDeliveriesOptions = {
  inwardRecordId?: string;
};

export default function useRecordInwardDeliveries(
  instituteId: string | undefined,
  outwardId: string | undefined,
  { inwardRecordId }: UseRecordInwardDeliveriesOptions = {},
) {
  const {
    data: inwardRecords = [],
    isLoading: isInwardLoading,
    isFetching: isInwardFetching,
    isFetchedAfterMount: isInwardsFetchedAfterMount,
  } = useQuery({
    queryKey: ["dvdms_record_inwards", instituteId, outwardId],
    queryFn: () => listAllRecordInwards(instituteId!, outwardId!),
    enabled: !!instituteId && !!outwardId,
  });

  const inwardRecordIds = inwardRecords.map((record) => record.id);

  const {
    data: deliveryResults,
    isLoading: isDeliveriesLoading,
    isFetchedAfterMount: isDeliveriesFetchedAfterMount,
  } = useQuery({
    queryKey: ["dvdms_record_deliveries", instituteId, inwardRecordIds],
    queryFn: async () => {
      const response = await apis.batchRequests.createChunked({
        requests: inwardRecords.map((record) => ({
          url: apis.recordInwards.deliveriesPath(instituteId!, record.id),
          method: HttpMethod.GET,
          body: { limit: LIST_ALL_PAGE_SIZE, ordering: "-created_date" },
          reference_id: record.id,
        })),
      });
      return response.results;
    },
    enabled: !!instituteId && inwardRecords.length > 0,
  });

  const deliveriesByInwardId = new Map<string, RecordDelivery[]>(
    deliveryResults?.map((result) => [
      result.reference_id,
      (result.data as PaginatedResponse<RecordDelivery> | undefined)?.results ??
        [],
    ]) ?? [],
  );

  const inwardRecord: RecordInward | undefined =
    inwardRecords.find((record) => record.id === inwardRecordId) ??
    inwardRecords[0];

  return {
    isLoading:
      isInwardLoading || (inwardRecords.length > 0 && isDeliveriesLoading),
    isInwardLoading,
    isInwardFetching,
    // Both lists have fetched since this mount (not cached data).
    isFetchedAfterMount:
      isInwardsFetchedAfterMount &&
      (inwardRecords.length === 0 || isDeliveriesFetchedAfterMount),
    inwardRecord,
    inwardRecords,
    deliveries: inwardRecord
      ? (deliveriesByInwardId.get(inwardRecord.id) ?? [])
      : [],
    deliveriesByInwardId,
  };
}
