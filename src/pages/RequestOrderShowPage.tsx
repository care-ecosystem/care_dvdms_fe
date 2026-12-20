import { FC, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { navigate } from "raviger";
import { toast } from "sonner";
import {
  Ban,
  Box,
  ChevronLeft,
  CircleAlert,
  Edit,
  EllipsisVertical,
  Inbox,
  Loader2Icon,
  Printer,
  RefreshCw,
} from "lucide-react";

import { apis } from "@/apis";
import { BatchError, performSuperBatchRequest } from "@/apis/query";
import { HttpMethod, PaginatedResponse } from "@/apis/types";
import {
  DISCARDED_RECORD_ORDER_STATUSES,
  I18N_NAMESPACE,
  LIST_FETCH_LIMIT,
  TERMINAL_RECORD_ORDER_STATUSES,
} from "@/lib/constants";
import {
  careExternalOrderPrintPath,
  dvdmsBasePath,
  dvdmsRecordPath,
} from "@/lib/paths";
import {
  chunk,
  cn,
  formatLookupId,
  formatQuantity,
  parseLookupId,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Autocomplete from "@/components/ui/autocomplete";
import { EmptyState } from "@/components/ui/empty-state";
import { NavTabs } from "@/components/ui/nav-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ShortcutBadge } from "@/components/keyboardShortcutComponents";
import { TableSkeleton } from "@/components/SkeletonLoading";
import BackButton from "@/components/BackButton";
import DvdmsIssuesTable from "@/components/DvdmsIssuesTable";
import OrderSummaryTable from "@/components/OrderSummaryTable";
import DvdmsIssueStatusBadge from "@/components/DvdmsIssueStatusBadge";
import {
  ShortcutProvider,
  useShortcutSubContext,
} from "@/context/ShortcutContext";
import { REQUEST_ORDER_STATUS_VARIANTS } from "@/types/requestOrder";
import {
  DvdmsIndentStatus,
  RecordOrder,
  RecordOrderOutward,
  dvdmsErrorKey,
  isRecordDeliveryReceived,
  toDvdmsIndentStatusKey,
} from "@/types/recordOrder";
import { SupplyRequest } from "@/types/supplyRequest";
import {
  ProductMapping,
  RecordOrderProductMapping,
} from "@/types/productMapping";
import { RecordItemOrderDrug } from "@/types/recordOrderItem";
import {
  SuperBatchRequestItem,
  SuperBatchResponseItem,
} from "@/types/superBatch";
import {
  DvdmsLookupDrug,
  DvdmsLookupGroup,
  DvdmsLookupSubgroup,
} from "@/types/dvdms_config";
import useRecordInwardDeliveries from "@/hooks/useRecordInwardDeliveries";

type RequestOrderShowPageProps = {
  facilityId: string;
  locationId: string;
  requestOrderId: string;
  recordOrderId: string;
};

const MAX_ITEMS_PER_BATCH = 50;

const DVDMS_SUBMISSION_POLL_INTERVAL_MS = 5_000;
const DVDMS_SUBMISSION_POLL_WINDOW_MS = 2 * 60 * 1_000;

const drugsKey = (groupId: number, subgroupId?: number) =>
  `${groupId}:${subgroupId ?? ""}`;

const subgroupKey = (groupId: number, subgroupId: number) =>
  `${groupId}:${subgroupId}`;

const listAllRecordOrderProductMappings = async (
  instituteId: string,
  recordOrderId: string,
) => {
  const firstPage = await apis.recordOrderProductMappings.list(
    instituteId,
    recordOrderId,
    { limit: LIST_FETCH_LIMIT, ordering: "-created_date" },
  );

  const remainingOffsets: number[] = [];
  for (
    let offset = LIST_FETCH_LIMIT;
    offset < firstPage.count;
    offset += LIST_FETCH_LIMIT
  ) {
    remainingOffsets.push(offset);
  }
  if (remainingOffsets.length === 0) return firstPage.results;

  const response = await apis.batchRequests.createChunked({
    requests: remainingOffsets.map((offset) => ({
      url: apis.recordOrderProductMappings.path(instituteId, recordOrderId),
      method: HttpMethod.GET,
      body: { limit: LIST_FETCH_LIMIT, offset, ordering: "-created_date" },
      reference_id: `product_mappings_${offset}`,
    })),
  });

  return [
    ...firstPage.results,
    ...response.results.flatMap(
      (result) =>
        (
          result.data as
            PaginatedResponse<RecordOrderProductMapping> | undefined
        )?.results ?? [],
    ),
  ];
};

const SUGGESTION_OPTION_PREFIX = "suggestion:";

const lookupDrugToSelection = (drug: DvdmsLookupDrug): RecordItemOrderDrug => ({
  id: String(drug.hstnum_item_id),
  name: drug.hststr_item_name,
  brand_id: String(drug.hstnum_itembrand_id),
  group_id: String(drug.hstnum_group_id),
  sub_group_id: String(drug.hstnum_subgroup_id),
  unit_id: String(drug.gnum_inventory_unitid),
  drug_category: drug.sstnum_item_cat_no,
});

/**
 * Every toast about an order failing to reach DVDMS shares this id, so the
 * detailed message from the outward's error replaces the generic one the
 * mutation raised rather than stacking a second toast beside it.
 */
const DVDMS_SYNC_ERROR_TOAST_ID = "dvdms-sync-error";

const RequestOrderShowPage: FC<RequestOrderShowPageProps> = (props) => (
  <ShortcutProvider>
    <RequestOrderShowPageContent {...props} />
  </ShortcutProvider>
);

const RequestOrderShowPageContent: FC<RequestOrderShowPageProps> = ({
  facilityId,
  locationId,
  requestOrderId,
  recordOrderId,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  useShortcutSubContext("facility:inventory");
  const queryClient = useQueryClient();

  const recordBasePath = dvdmsRecordPath(
    facilityId,
    locationId,
    requestOrderId,
    recordOrderId,
  );

  const [currentTab, setCurrentTab] = useState<
    "requested-items" | "dvdms-issues" | "order-summary"
  >("requested-items");

  const [tableItems, setTableItems] = useState<SupplyRequest[]>([]);
  const [selectedDrugs, setSelectedDrugs] = useState<
    Record<string, RecordItemOrderDrug | undefined>
  >({});
  const [selectedGroupBySupplyRequestId, setSelectedGroupBySupplyRequestId] =
    useState<Record<string, number | undefined>>({});
  const [
    selectedSubgroupBySupplyRequestId,
    setSelectedSubgroupBySupplyRequestId,
  ] = useState<Record<string, number | undefined>>({});
  const [subgroupsByGroupId, setSubgroupsByGroupId] = useState<
    Record<number, DvdmsLookupSubgroup[]>
  >({});
  const [drugsByGroupAndSubgroup, setDrugsByGroupAndSubgroup] = useState<
    Record<string, DvdmsLookupDrug[]>
  >({});

  const { data: order, isLoading } = useQuery({
    queryKey: ["dvdms_request_order", facilityId, requestOrderId],
    queryFn: () => apis.requestOrders.retrieve(facilityId, requestOrderId),
  });

  const SUPPLY_REQUESTS_PAGE_SIZE = 14;

  const { data: supplyRequestsData, isLoading: isSupplyRequestsLoading } =
    useQuery({
      queryKey: ["dvdms_supply_requests", requestOrderId],
      queryFn: () =>
        apis.supplyRequests.list({
          order: requestOrderId,
          ordering: "-created_date",
          limit: SUPPLY_REQUESTS_PAGE_SIZE,
          offset: 0,
        }),
    });

  const [loadedSupplyRequestsCount, setLoadedSupplyRequestsCount] = useState(0);
  const [hasSavedOnce, setHasSavedOnce] = useState(false);
  // Reopens a saved (pending) order's drug mapping before it is sent.
  const [isEditingItems, setIsEditingItems] = useState(false);

  useEffect(() => {
    setTableItems(supplyRequestsData?.results ?? []);
    setLoadedSupplyRequestsCount(supplyRequestsData?.results.length ?? 0);
  }, [supplyRequestsData]);

  const totalSupplyRequestsCount = supplyRequestsData?.count ?? 0;
  const hasMoreSupplyRequests =
    loadedSupplyRequestsCount < totalSupplyRequestsCount;

  const loadBalanceSupplyRequestsMutation = useMutation({
    mutationFn: () =>
      apis.supplyRequests.list({
        order: requestOrderId,
        ordering: "-created_date",
        limit: SUPPLY_REQUESTS_PAGE_SIZE,
        offset: loadedSupplyRequestsCount,
      }),
    onSuccess: (data) => {
      setTableItems((prev) => {
        const existingIds = new Set(prev.map((item) => item.id));
        const balanceItems = data.results.filter(
          (item) => !existingIds.has(item.id),
        );
        return [...prev, ...balanceItems];
      });
      setLoadedSupplyRequestsCount((prev) => prev + data.results.length);
    },
  });

  const { data: institute, isPending: isInstitutePending } = useQuery({
    queryKey: ["dvdms_institute", facilityId],
    queryFn: () => apis.institutes.get(facilityId),
  });

  const recordOrderStatusQueryKey = [
    "dvdms_record_order_status",
    institute?.id,
    requestOrderId,
  ];

  const dvdmsSubmissionPollInterval = () => {
    const order = queryClient
      .getQueryData<PaginatedResponse<RecordOrder>>(recordOrderStatusQueryKey)
      ?.results?.find((item) => item.id === recordOrderId);
    if (order?.status !== "approved") {
      return false;
    }
    const outwardRow = queryClient.getQueryData<
      PaginatedResponse<RecordOrderOutward>
    >(["dvdms_record_order_outward", institute?.id, order.id])?.results?.[0];

    if (outwardRow?.eaushadhi_indent_no) {
      return false;
    }

    const outwardFailedAt =
      outwardRow?.status === "failed"
        ? Date.parse(outwardRow.modified_date)
        : Number.NaN;
    const approvedAt = Date.parse(order.modified_date);
    if (
      Number.isFinite(outwardFailedAt) &&
      (!Number.isFinite(approvedAt) || outwardFailedAt >= approvedAt)
    ) {
      return false;
    }

    const changedAt = [order.modified_date, outwardRow?.modified_date]
      .map((value) => (value ? Date.parse(value) : Number.NaN))
      .filter((value) => Number.isFinite(value));
    const lastChangedAt = Math.max(...changedAt);
    if (
      changedAt.length === 0 ||
      Date.now() - lastChangedAt > DVDMS_SUBMISSION_POLL_WINDOW_MS
    ) {
      return false;
    }
    return DVDMS_SUBMISSION_POLL_INTERVAL_MS;
  };

  const isRecordOrderEnabled = !!institute?.id;

  const { data: recordOrdersData, isPending: isRecordOrderPending } = useQuery({
    queryKey: recordOrderStatusQueryKey,
    queryFn: () =>
      apis.recordOrders.list(institute!.id, {
        order: requestOrderId,
        limit: LIST_FETCH_LIMIT,
        ordering: "-created_date",
      }),
    enabled: isRecordOrderEnabled,
    refetchInterval: dvdmsSubmissionPollInterval,
  });
  const recordOrder = recordOrdersData?.results?.find(
    (item) => item.id === recordOrderId,
  );

  const recordItemOrdersQueryKey = [
    "dvdms_record_item_orders",
    institute?.id,
    recordOrder?.id,
  ];

  const { data: recordItemOrdersData } = useQuery({
    queryKey: recordItemOrdersQueryKey,
    queryFn: () =>
      apis.item.list(institute!.id, recordOrder!.id, { limit: 100 }),
    enabled: !!institute?.id && !!recordOrder?.id,
  });

  const { data: productMappings } = useQuery({
    queryKey: ["dvdms_product_mappings", institute?.id, recordOrder?.id],
    queryFn: () =>
      listAllRecordOrderProductMappings(institute!.id, recordOrder!.id),
    enabled: !!institute?.id && !!recordOrder?.id,
  });

  const isOutwardStatus =
    !!recordOrder?.status && !["draft", "pending"].includes(recordOrder.status);
  const showCareIndentNo =
    !!recordOrder?.status && recordOrder.status !== "draft";

  const isOutwardEnabled =
    !!institute?.id && !!recordOrder?.id && isOutwardStatus;

  const { data: outwardData, isPending: isOutwardPending } = useQuery({
    queryKey: ["dvdms_record_order_outward", institute?.id, recordOrder?.id],
    queryFn: () =>
      apis.recordOrderOutward.list(institute!.id, recordOrder!.id, {
        limit: 1,
      }),
    enabled: isOutwardEnabled,
    refetchInterval: dvdmsSubmissionPollInterval,
  });
  const outward = outwardData?.results?.[0];
  const hasStaleOutwardFailure =
    outward?.status === "failed" && recordOrder?.status !== "failed";
  const displayStatus =
    recordOrder?.status === "approved" &&
    !!outward?.status &&
    !hasStaleOutwardFailure
      ? outward.status
      : recordOrder?.status;

  /**
   * The CARE order was voided while its DVDMS indent is still open.
   *
   */
  const isOrderVoided =
    order?.status === "entered_in_error" || order?.status === "abandoned";
  const hasOpenIndent =
    !!outward?.eaushadhi_indent_no &&
    !!recordOrder?.status &&
    ![...DISCARDED_RECORD_ORDER_STATUSES, "completed"].includes(
      recordOrder.status,
    );
  const notifiedOpenIndentRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOrderVoided || !hasOpenIndent) return;

    const indentNo = outward?.eaushadhi_indent_no ?? "";
    if (notifiedOpenIndentRef.current === indentNo) return;
    notifiedOpenIndentRef.current = indentNo;

    toast.error(t("order_voided_with_open_indent"), {
      description: t("order_voided_with_open_indent_description", {
        indentNo,
      }),
    });
  }, [isOrderVoided, hasOpenIndent, outward?.eaushadhi_indent_no, t]);

  /**
   * What DVDMS reported on the last failed sync, when it reported anything.
   *
   * Not gated on the outward's status: a sync can fail — fetching the issue,
   * say — while the outward stays submitted, so the error is the only sign
   * anything went wrong.
   *
   * Declared with the other top-level hooks, above this page's loading and
   * not-found returns, so the hook order never changes between renders.
   */
  const outwardError = outward?.meta?.error;
  const notifiedOutwardErrorRef = useRef<string | null>(null);

  useEffect(() => {
    const hasFailed = displayStatus === "failed";
    if (!outwardError && !hasFailed) return;

    // One toast per failure: the outward is polled, so without this the same
    // error would be reported every few seconds.
    const errorKey =
      outwardError?.sync_log_id ??
      outwardError?.failed_at ??
      outwardError?.code ??
      "failed";
    if (notifiedOutwardErrorRef.current === errorKey) return;
    notifiedOutwardErrorRef.current = errorKey;

    toast.error(
      outwardError
        ? t(dvdmsErrorKey(outwardError))
        : t("record_order_failed_description"),
      { id: DVDMS_SYNC_ERROR_TOAST_ID },
    );
  }, [outwardError, displayStatus, t]);

  const canSyncDvdmsStatus =
    !!outward?.eaushadhi_indent_no &&
    !!recordOrder?.status &&
    !TERMINAL_RECORD_ORDER_STATUSES.includes(recordOrder.status);

  const {
    inwardRecords: dvdmsIssues,
    deliveriesByInwardId,
    isLoading: isInwardsLoading,
  } = useRecordInwardDeliveries(institute?.id, outward?.id);

  const isIssuesLoading =
    isInstitutePending ||
    (isRecordOrderEnabled && isRecordOrderPending) ||
    (isOutwardEnabled && isOutwardPending) ||
    isInwardsLoading;

  const areAllIssuesDelivered =
    dvdmsIssues.length > 0 &&
    dvdmsIssues.every((issue) => {
      const deliveries = deliveriesByInwardId.get(issue.id) ?? [];
      return (
        deliveries.length > 0 &&
        deliveries.every((delivery) =>
          isRecordDeliveryReceived(delivery.status),
        )
      );
    });

  const existingItemBySupplyRequestId = new Map(
    (recordItemOrdersData?.results ?? []).map((item) => [
      item.supply_request.id,
      item,
    ]),
  );

  const defaultMappingBySupplyRequestId = new Map(
    (productMappings ?? [])
      .filter((mapping) => mapping.product_mapping)
      .map((mapping) => [mapping.supply_request.id, mapping.product_mapping!]),
  );

  const suggestedDrugBySupplyRequestId = new Map(
    (productMappings ?? [])
      .filter((mapping) => mapping.product_mapping)
      .map((mapping) => [
        mapping.supply_request.id,
        mapping.product_mapping!.eaushadhi_drug_details,
      ]),
  );

  const [lookupGroupsData, setLookupGroupsData] = useState<
    DvdmsLookupGroup[] | undefined
  >(undefined);
  const [isLookupGroupsLoading, setIsLookupGroupsLoading] = useState(false);

  const [hasLookupGroupsFailed, setHasLookupGroupsFailed] = useState(false);
  const [failedSubgroupGroupIds, setFailedSubgroupGroupIds] = useState<
    Set<number>
  >(new Set());

  const ensureGroupsLoaded = async () => {
    if (!institute?.id || lookupGroupsData || isLookupGroupsLoading) return;
    const instituteId = institute.id;
    setIsLookupGroupsLoading(true);
    setHasLookupGroupsFailed(false);
    try {
      const data = await queryClient.fetchQuery({
        queryKey: ["dvdms_lookup_groups", instituteId],
        queryFn: () => apis.institutes.lookupGroups(instituteId),
      });
      setLookupGroupsData(data);
    } catch {
      setHasLookupGroupsFailed(true);
    } finally {
      setIsLookupGroupsLoading(false);
    }
  };

  const [loadingSubgroupGroupIds, setLoadingSubgroupGroupIds] = useState<
    Set<number>
  >(new Set());
  const [loadingDrugKeys, setLoadingDrugKeys] = useState<Set<string>>(
    new Set(),
  );

  const ensureSubgroupsLoaded = async (groupId: number) => {
    if (
      !institute?.id ||
      subgroupsByGroupId[groupId] ||
      loadingSubgroupGroupIds.has(groupId)
    )
      return;
    const instituteId = institute.id;
    setLoadingSubgroupGroupIds((prev) => new Set(prev).add(groupId));
    setFailedSubgroupGroupIds((prev) => {
      if (!prev.has(groupId)) return prev;
      const next = new Set(prev);
      next.delete(groupId);
      return next;
    });
    try {
      const data = await queryClient.fetchQuery({
        queryKey: ["dvdms_lookup_subgroups", instituteId, groupId],
        queryFn: () =>
          apis.institutes.lookupSubgroups(instituteId, String(groupId)),
      });
      setSubgroupsByGroupId((prev) => ({ ...prev, [groupId]: data }));
    } catch {
      setFailedSubgroupGroupIds((prev) => new Set(prev).add(groupId));
    } finally {
      setLoadingSubgroupGroupIds((prev) => {
        const next = new Set(prev);
        next.delete(groupId);
        return next;
      });
    }
  };

  const ensureDrugsLoaded = async (groupId: number, subgroupId?: number) => {
    if (!institute?.id) return;
    const key = drugsKey(groupId, subgroupId);
    if (drugsByGroupAndSubgroup[key] || loadingDrugKeys.has(key)) return;
    const instituteId = institute.id;
    setLoadingDrugKeys((prev) => new Set(prev).add(key));
    try {
      const data = await queryClient.fetchQuery({
        queryKey: ["dvdms_lookup_drugs", instituteId, groupId, subgroupId],
        queryFn: () =>
          apis.institutes.lookupDrugs(instituteId, {
            hstnum_group_id: String(groupId),
            ...(subgroupId !== undefined
              ? { hstnum_subgroup_id: String(subgroupId) }
              : {}),
          }),
      });
      setDrugsByGroupAndSubgroup((prev) => ({ ...prev, [key]: data }));
    } finally {
      setLoadingDrugKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const drugsNeedingLookupNames = useMemo(
    () => [
      ...(recordItemOrdersData?.results ?? []).map((item) => item.drug),
      ...(productMappings ?? [])
        .map((mapping) => mapping.product_mapping?.eaushadhi_drug_details)
        .filter((drug): drug is RecordItemOrderDrug => !!drug),
    ],
    [recordItemOrdersData, productMappings],
  );

  const hasGroupIdsNeedingNames = useMemo(
    () =>
      drugsNeedingLookupNames.some(
        (drug) => parseLookupId(drug.group_id) !== undefined,
      ),
    [drugsNeedingLookupNames],
  );

  const groupIdsNeedingSubgroupNames = useMemo(() => {
    const groupIds = new Set<number>();
    drugsNeedingLookupNames.forEach((drug) => {
      const groupId = parseLookupId(drug.group_id);
      if (
        groupId !== undefined &&
        parseLookupId(drug.sub_group_id) !== undefined
      )
        groupIds.add(groupId);
    });
    return Array.from(groupIds);
  }, [drugsNeedingLookupNames]);

  useEffect(() => {
    if (!institute?.id) return;
    if (hasGroupIdsNeedingNames) ensureGroupsLoaded();
    groupIdsNeedingSubgroupNames.forEach((groupId) =>
      ensureSubgroupsLoaded(groupId),
    );
  }, [institute?.id, hasGroupIdsNeedingNames, groupIdsNeedingSubgroupNames]);

  const groupNameById = useMemo(() => {
    const names = new Map<number, string>();
    (lookupGroupsData ?? []).forEach((group) =>
      names.set(group.hstnumGroupId, group.hststrGroupName),
    );
    return names;
  }, [lookupGroupsData]);

  const subgroupNameById = useMemo(() => {
    const names = new Map<string, string>();
    Object.values(subgroupsByGroupId).forEach((subgroups) =>
      subgroups.forEach((subgroup) =>
        names.set(
          subgroupKey(subgroup.hstnumGroupId, subgroup.hstnumSubgroupId),
          subgroup.hststrSubgroupName,
        ),
      ),
    );
    return names;
  }, [subgroupsByGroupId]);

  const groupLabel = (groupId: number) =>
    groupNameById.get(groupId) ?? String(groupId);

  const subgroupLabel = (groupId: number, subgroupId: number) =>
    subgroupNameById.get(subgroupKey(groupId, subgroupId)) ??
    String(subgroupId);

  const isLookupNamesLoading =
    (hasGroupIdsNeedingNames && !lookupGroupsData && !hasLookupGroupsFailed) ||
    groupIdsNeedingSubgroupNames.some(
      (groupId) =>
        !subgroupsByGroupId[groupId] && !failedSubgroupGroupIds.has(groupId),
    );

  const isRequestedItemsLoading =
    isInstitutePending ||
    (isRecordOrderEnabled && isRecordOrderPending) ||
    (!!institute?.id &&
      !!recordOrder?.id &&
      (!recordItemOrdersData || !productMappings)) ||
    isLookupNamesLoading;

  useEffect(() => {
    setSelectedDrugs((prev) => {
      let changed = false;
      const next = { ...prev };
      tableItems.forEach((item) => {
        if (next[item.id]) return;
        const drug =
          existingItemBySupplyRequestId.get(item.id)?.drug ??
          suggestedDrugBySupplyRequestId.get(item.id);
        if (drug) {
          next[item.id] = drug;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    setSelectedGroupBySupplyRequestId((prev) => {
      let changed = false;
      const next = { ...prev };
      tableItems.forEach((item) => {
        if (next[item.id] !== undefined) return;
        const drug =
          existingItemBySupplyRequestId.get(item.id)?.drug ??
          suggestedDrugBySupplyRequestId.get(item.id);
        const groupId = parseLookupId(drug?.group_id);
        if (groupId !== undefined) {
          next[item.id] = groupId;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    setSelectedSubgroupBySupplyRequestId((prev) => {
      let changed = false;
      const next = { ...prev };
      tableItems.forEach((item) => {
        if (next[item.id] !== undefined) return;
        const drug =
          existingItemBySupplyRequestId.get(item.id)?.drug ??
          suggestedDrugBySupplyRequestId.get(item.id);
        const subgroupId = parseLookupId(drug?.sub_group_id);
        if (subgroupId !== undefined) {
          next[item.id] = subgroupId;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableItems, recordItemOrdersData, productMappings]);

  const isSavingItemsRef = useRef(false);

  const saveItemsMutation = useMutation({
    mutationFn: async () => {
      if (!institute?.id || !recordOrder?.id) {
        throw new Error("Missing institute or record order");
      }
      const instituteId = institute.id;
      const recordOrderId = recordOrder.id;

      const itemRequests: SuperBatchRequestItem[] = tableItems
        .filter(
          (item) =>
            selectedDrugs[item.id] &&
            !existingItemBySupplyRequestId.has(item.id),
        )
        .map((item) => ({
          url: apis.item.path(instituteId, recordOrderId),
          method: HttpMethod.POST,
          body: {
            supply_request: item.id,
            // drug_id carries the DVDMS brand id (unique); item ids repeat across brands
            drug_id: selectedDrugs[item.id]!.brand_id,
          },
          reference_id: `item-${item.id}`,
        }));

      tableItems.forEach((item) => {
        const existingItem = existingItemBySupplyRequestId.get(item.id);
        const drug = selectedDrugs[item.id];
        if (
          !existingItem ||
          !drug ||
          existingItem.drug?.brand_id === drug.brand_id
        )
          return;
        itemRequests.push({
          url: `${apis.item.path(instituteId, recordOrderId)}${existingItem.id}/`,
          method: HttpMethod.PATCH,
          body: { drug_id: drug.brand_id },
          reference_id: `item-${item.id}`,
        });
      });

      const itemBatches = chunk(itemRequests, MAX_ITEMS_PER_BATCH);
      await Promise.all(
        itemBatches.map((requests) => apis.superBatch.create({ requests })),
      );

      if (recordOrder.status !== "draft") return;
      return apis.recordOrders.update(instituteId, recordOrderId, {
        status: "pending",
      });
    },
    onSuccess: () => {
      toast.success(t("items_saved"));
      setHasSavedOnce(true);
      setIsEditingItems(false);
      queryClient.invalidateQueries({ queryKey: recordItemOrdersQueryKey });
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_order_status", institute?.id, requestOrderId],
      });
    },
    onSettled: () => {
      isSavingItemsRef.current = false;
    },
    onError: (error: {
      data?: { results?: SuperBatchResponseItem[] };
      message?: string;
    }) => {
      const failedItem = error?.data?.results?.find(
        (result) => result.status_code > 299,
      );
      const failedItemMessage = (
        failedItem?.data as { error?: string } | undefined
      )?.error;
      toast.error(failedItemMessage || error?.message || t("save_failed"));
    },
  });

  const approveRecordOrderMutation = useMutation({
    mutationFn: () => {
      if (!institute?.id || !recordOrder?.id) {
        throw new Error("Missing institute or record order");
      }
      return apis.recordOrders.update(institute.id, recordOrder.id, {
        status: "approved",
      });
    },
    onSuccess: () => {
      toast.success(t("record_order_approved"));
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_order_status", institute?.id, requestOrderId],
      });
      queryClient.invalidateQueries({
        queryKey: [
          "dvdms_record_order_outward",
          institute?.id,
          recordOrder?.id,
        ],
      });
    },
    onError: () => {
      toast.error(t("record_order_approve_failed"), {
        id: DVDMS_SYNC_ERROR_TOAST_ID,
      });
    },
  });

  const retryRecordOrderMutation = useMutation({
    mutationFn: () => {
      if (!institute?.id || !recordOrder?.id) {
        throw new Error("Missing institute or record order");
      }
      return apis.recordOrders.update(institute.id, recordOrder.id, {
        status: "approved",
      });
    },
    onSuccess: () => {
      toast.success(t("record_order_retried"));
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_order_status", institute?.id, requestOrderId],
      });
      queryClient.invalidateQueries({
        queryKey: [
          "dvdms_record_order_outward",
          institute?.id,
          recordOrder?.id,
        ],
      });
    },
    onError: () => {
      toast.error(t("record_order_retry_failed"), {
        id: DVDMS_SYNC_ERROR_TOAST_ID,
      });
    },
  });

  const discardRecordOrderMutation = useMutation({
    mutationFn: (status: "entered_in_error" | "abandoned") => {
      if (!institute?.id || !recordOrder?.id) {
        throw new Error("Missing institute or record order");
      }
      return apis.recordOrders.update(institute.id, recordOrder.id, { status });
    },
    onSuccess: (_, status) => {
      toast.success(t("record_order_marked_as", { status: t(status) }));
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_order_status", institute?.id, requestOrderId],
      });
      queryClient.invalidateQueries({
        queryKey: ["dvdms_request_order", facilityId, requestOrderId],
      });
    },
    onError: () => {
      toast.error(t("record_order_mark_failed"));
    },
  });

  const completeRecordOrderMutation = useMutation({
    mutationFn: () => {
      if (!institute?.id || !recordOrder?.id || !order) {
        throw new Error("Missing institute, record order or request order");
      }

      return performSuperBatchRequest({
        requests: [
          {
            reference_id: "record-order",
            url: apis.recordOrders.path(institute.id, recordOrder.id),
            method: HttpMethod.PATCH,
            body: { status: "completed" },
          },
          {
            reference_id: "request-order",
            url: apis.requestOrders.path(facilityId, order.id),
            method: HttpMethod.PATCH,
            body: {
              id: order.id,
              status: "completed",
              name: order.name,
              note: order.note ?? "",
              intent: order.intent,
              category: order.category,
              priority: order.priority,
              reason: order.reason,
            },
          },
        ],
      });
    },
    onSuccess: () => {
      toast.success(t("record_order_completed"));
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_order_status", institute?.id, requestOrderId],
      });
      queryClient.invalidateQueries({
        queryKey: ["dvdms_request_order", facilityId, requestOrderId],
      });
    },
    onError: (error: unknown) => {
      const message =
        error instanceof BatchError ? error.errorMessages[0] : undefined;
      toast.error(message || t("record_order_complete_failed"));
    },
  });

  const fetchInwardsMutation = useMutation({
    mutationFn: () => {
      if (!institute?.id || !recordOrder?.id) {
        throw new Error("Missing institute or record order");
      }
      return apis.recordOrderOutward.fetchInwards(institute.id, recordOrder.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [
          "dvdms_record_order_outward",
          institute?.id,
          recordOrder?.id,
        ],
      });
      queryClient.invalidateQueries({ queryKey: ["dvdms_record_inwards"] });
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_delivery_detail"],
      });
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_order_status", institute?.id, requestOrderId],
      });
    },
  });
  const indentStatus = outward?.eaushadhi_indent_status
    ? toDvdmsIndentStatusKey(outward.eaushadhi_indent_status)
    : undefined;
  const isAwaitingFirstIssue =
    indentStatus === DvdmsIndentStatus.issued &&
    !isInwardsLoading &&
    dvdmsIssues.length === 0;

  const [isRefreshingInwards, setIsRefreshingInwards] = useState(false);

  /**
   * Re-reads the issues DVDMS has already sent, without asking DVDMS for them again.
   */
  const refreshInwards = async () => {
    if (isRefreshingInwards) return;
    setIsRefreshingInwards(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["dvdms_record_inwards", institute?.id, outward?.id],
        }),
        queryClient.invalidateQueries({
          queryKey: ["dvdms_record_deliveries", institute?.id],
        }),
      ]);
    } finally {
      setIsRefreshingInwards(false);
    }
  };
  const handleSupplyDeliveryAction = (action: string) => {
    if (action !== "save") return;
    if (isSavingItemsRef.current) return;
    isSavingItemsRef.current = true;
    saveItemsMutation.mutate();
  };

  const hasUnselectedDrug = tableItems.some((item) => !selectedDrugs[item.id]);

  if (isLoading || isSupplyRequestsLoading) {
    return (
      <div className="md:px-6 py-0 space-y-4 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-4 min-w-0">
            <Skeleton className="size-9 shrink-0 rounded-md" />
            <div className="space-y-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-72" />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <Skeleton className="h-9 w-24 rounded-md" />
            <Skeleton className="h-9 w-32 rounded-md" />
          </div>
        </div>

        <Card className="border-none rounded-lg">
          <CardContent className="p-6">
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-8">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="space-y-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-6 w-32" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="border-none rounded-lg">
          <CardContent className="space-y-4 p-4">
            <div className="space-y-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-64" />
            </div>
            <TableSkeleton count={5} />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="p-6 text-sm text-gray-500">
        {t("request_order_not_found")}
      </div>
    );
  }

  const recordOrderStatus = recordOrder?.status;
  const isDraftStatus = recordOrderStatus === "draft";
  const isViewOnlyStatus = !isDraftStatus && !isEditingItems;
  const isApprovable =
    recordOrderStatus === "draft" || recordOrderStatus === "pending";
  const isPendingStatus = recordOrderStatus === "pending";
  const isFailedStatus = displayStatus === "failed";

  const canMarkAsCompleted =
    areAllIssuesDelivered &&
    !!recordOrderStatus &&
    ![
      "draft",
      "pending",
      "completed",
      ...DISCARDED_RECORD_ORDER_STATUSES,
    ].includes(recordOrderStatus);

  return (
    <div className="md:px-6 py-0 space-y-4 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-4 min-w-0">
          <BackButton
            size="icon"
            className="shrink-0"
            fallback={dvdmsBasePath(facilityId, locationId)}
          >
            <ChevronLeft />
            <span className="sr-only">{t("back")}</span>
          </BackButton>
          <div>
            <h4 className="text-lg font-semibold text-gray-950">
              {recordOrder?.name}
            </h4>
            <p className="text-sm text-gray-700">
              {t("delivery_request_to")}{" "}
              <span className="font-semibold text-gray-700">
                {order.origin?.name || order.supplier?.name || t("origin")}
              </span>{" "}
              {t("to")}{" "}
              <span className="font-semibold text-gray-700">
                {order.destination?.name || t("destination")}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
          <Button
            variant="outline"
            onClick={() =>
              navigate(
                careExternalOrderPrintPath(
                  facilityId,
                  locationId,
                  requestOrderId,
                ),
              )
            }
          >
            <Printer className="size-4" /> {t("print")}
            <ShortcutBadge actionId="print-button" />
          </Button>
          {canSyncDvdmsStatus && (
            <Button
              variant="primary"
              onClick={() =>
                isAwaitingFirstIssue
                  ? refreshInwards()
                  : fetchInwardsMutation.mutate(undefined, {
                      onSuccess: () =>
                        toast.success(t("eaushadhi_status_synced")),
                      onError: () =>
                        toast.error(t("eaushadhi_status_sync_failed")),
                    })
              }
              disabled={fetchInwardsMutation.isPending || isRefreshingInwards}
            >
              <RefreshCw
                className={cn(
                  "size-4",
                  (fetchInwardsMutation.isPending || isRefreshingInwards) &&
                    "animate-spin",
                )}
              />{" "}
              {t("fetch_dvdms_status")}
              <ShortcutBadge actionId="fetch-dvdms-status" />
            </Button>
          )}
          {canMarkAsCompleted && (
            <Button
              onClick={() => completeRecordOrderMutation.mutate()}
              disabled={completeRecordOrderMutation.isPending}
            >
              {completeRecordOrderMutation.isPending && (
                <Loader2Icon className="size-4 animate-spin" />
              )}
              {completeRecordOrderMutation.isPending
                ? t("saving")
                : t("mark_as_completed")}
              <ShortcutBadge actionId="mark-as" />
            </Button>
          )}
          {recordOrder?.status == "draft" && (
            <Button
              variant="outline"
              onClick={() => navigate(`${recordBasePath}/edit`)}
            >
              <Edit className="size-4" /> {t("edit")}
              <ShortcutBadge actionId="edit-order" />
            </Button>
          )}
          {isPendingStatus && !isEditingItems && (
            <Button
              variant="outline"
              onClick={() => setIsEditingItems(true)}
              disabled={approveRecordOrderMutation.isPending}
            >
              <Edit className="size-4" /> {t("edit")}
              <ShortcutBadge actionId="edit-order" />
            </Button>
          )}
          {isFailedStatus && (
            <Button
              type="button"
              onClick={() => retryRecordOrderMutation.mutate()}
              disabled={retryRecordOrderMutation.isPending}
            >
              {retryRecordOrderMutation.isPending && (
                <Loader2Icon className="size-4 animate-spin" />
              )}
              {t("resend_to_dvdms")}
            </Button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              {isDraftStatus && (
                <Button variant="outline" className="border-gray-400 px-2">
                  <EllipsisVertical />
                </Button>
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild className="text-primary-900">
                <Button
                  variant="ghost"
                  onClick={() =>
                    discardRecordOrderMutation.mutate("entered_in_error")
                  }
                  disabled={discardRecordOrderMutation.isPending}
                  className="w-full flex flex-row self-center font-semibold"
                >
                  <CircleAlert className="mr-1" />
                  <span>{t("mark_as_entered_in_error")}</span>
                </Button>
              </DropdownMenuItem>
              <DropdownMenuItem asChild className="text-primary-900">
                <Button
                  variant="ghost"
                  onClick={() => discardRecordOrderMutation.mutate("abandoned")}
                  disabled={discardRecordOrderMutation.isPending}
                  className="w-full flex flex-row justify-stretch items-center font-semibold"
                >
                  <Ban className="mr-1" />
                  {t("mark_as_abandoned")}
                </Button>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Card className="border-none rounded-lg">
        <CardContent className="space-y-1 p-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-8">
            <div>
              <label className="text-sm font-medium text-gray-700">
                {t("deliver_to")}
              </label>
              <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                {order.destination?.name ?? "—"}
              </div>
            </div>

            {recordOrder?.institute_supplier && (
              <div>
                <label className="text-sm font-medium text-gray-700">
                  {t("eaushadhi_supplier")}
                </label>
                <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                  {recordOrder.institute_supplier.eaushadhi_warehouse_name}
                </div>
                {recordOrder.institute_supplier.eaushadhi_warehouse_id && (
                  <p className="text-xs text-gray-500 wrap-break-word">
                    {t("eaushadhi_warehouse_id")}:{" "}
                    {recordOrder.institute_supplier.eaushadhi_warehouse_id}
                  </p>
                )}
              </div>
            )}

            {recordOrder?.institute_store && (
              <div>
                <label className="text-sm font-medium text-gray-700">
                  {t("eaushadhi_store")}
                </label>
                <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                  {recordOrder.institute_store.eaushadhi_store_name}
                </div>
                {recordOrder.institute_store.eaushadhi_store_id && (
                  <p className="text-xs text-gray-500 wrap-break-word">
                    {t("eaushadhi_store_id")}:{" "}
                    {recordOrder.institute_store.eaushadhi_store_id}
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="text-sm font-medium text-gray-700">
                {t("items")}
              </label>
              <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                {totalSupplyRequestsCount} {t("items")}
              </div>
            </div>

            {displayStatus && (
              <div>
                <label className="text-sm font-medium text-gray-700">
                  {t("status")}
                </label>
                <div>
                  <Badge
                    className="rounded-sm"
                    variant={
                      REQUEST_ORDER_STATUS_VARIANTS[displayStatus] ??
                      "secondary"
                    }
                  >
                    {t(displayStatus)}
                  </Badge>
                </div>
              </div>
            )}

            {showCareIndentNo && (
              <div>
                <label className="text-sm font-medium text-gray-700">
                  {t("care_indent_no")}
                </label>
                <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                  {recordOrder?.care_indent_no ?? "—"}
                </div>
              </div>
            )}

            {isOutwardStatus && outward && (
              <>
                <div className="col-span-full border-t border-gray-100" />

                <div>
                  <label className="text-sm font-medium text-gray-700">
                    {t("eaushadhi_indent_no")}
                  </label>
                  <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                    {outward.eaushadhi_indent_no ?? "—"}
                  </div>
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-700 whitespace-nowrap">
                    {t("eaushadhi_indent_status")}
                  </label>
                  <div>
                    {isAwaitingFirstIssue ? (
                      <Badge variant="yellow" className="rounded-sm">
                        {t("processing_received_issue")}
                      </Badge>
                    ) : outward.eaushadhi_indent_status ? (
                      <DvdmsIssueStatusBadge
                        status={outward.eaushadhi_indent_status}
                      />
                    ) : (
                      <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                        —
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {order.note && (
            <div className="pt-3">
              <label className="text-sm font-medium text-gray-700">
                {t("note")}
              </label>
              <p className="text-sm whitespace-pre-wrap">{order.note}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="mt-2 pb-4">
        <NavTabs
          tabs={{
            "requested-items": {
              label: t("requested_items"),
              component: (
                <Card className="border-none rounded-lg">
                  <CardContent className="space-y-4 p-4">
                    <div>
                      <h3 className="text-base font-semibold text-gray-950">
                        {t("drug_list_mapping")}
                      </h3>
                      <p className="text-sm text-gray-500">
                        {t("drug_list_mapping_description")}
                      </p>
                    </div>

                    <div className="space-y-4">
                      {isRequestedItemsLoading ? (
                        <TableSkeleton count={5} />
                      ) : tableItems.length > 0 ? (
                        <>
                          <Table
                            className={cn(
                              "min-w-[44rem]",
                              !isViewOnlyStatus && "table-fixed",
                            )}
                          >
                            <TableHeader>
                              <TableRow>
                                <TableHead rowSpan={2} className="w-[22%]">
                                  {t("product")}
                                </TableHead>
                                <TableHead rowSpan={2} className="w-[15%]">
                                  {t("category")}
                                </TableHead>
                                <TableHead rowSpan={2} className="w-[12%]">
                                  {t("qty")}
                                </TableHead>
                                <TableHead
                                  colSpan={3}
                                  className="w-[51%] text-center border-b"
                                >
                                  {t("dvdms_drug_details")}
                                </TableHead>
                              </TableRow>
                              <TableRow>
                                <TableHead className="w-[17%]">
                                  {t("group")}
                                  {!isViewOnlyStatus && (
                                    <span className="text-red-500">*</span>
                                  )}
                                </TableHead>
                                <TableHead className="w-[17%]">
                                  {t("subgroup")}
                                </TableHead>
                                <TableHead className="w-[17%]">
                                  {t("drug_name")}
                                  {!isViewOnlyStatus && (
                                    <span className="text-red-500">*</span>
                                  )}
                                </TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {tableItems.map((item) => {
                                // Brand id: the picker value and request key
                                const selectedDrugId =
                                  selectedDrugs[item.id]?.brand_id ?? "";
                                const readOnlyDrug =
                                  existingItemBySupplyRequestId.get(item.id)
                                    ?.drug ?? selectedDrugs[item.id];
                                const readOnlyGroupId = parseLookupId(
                                  readOnlyDrug?.group_id,
                                );
                                const readOnlySubgroupId = parseLookupId(
                                  readOnlyDrug?.sub_group_id,
                                );

                                const selectedGroupId =
                                  selectedGroupBySupplyRequestId[item.id];
                                const selectedSubgroupId =
                                  selectedSubgroupBySupplyRequestId[item.id];
                                const subgroupOptions =
                                  selectedGroupId !== undefined
                                    ? (subgroupsByGroupId[selectedGroupId] ??
                                      [])
                                    : [];
                                const isSubgroupsLoading =
                                  selectedGroupId !== undefined &&
                                  loadingSubgroupGroupIds.has(selectedGroupId);
                                const drugsCacheKey =
                                  selectedGroupId !== undefined
                                    ? drugsKey(
                                        selectedGroupId,
                                        selectedSubgroupId,
                                      )
                                    : undefined;
                                const catalogDrugOptions =
                                  drugsCacheKey !== undefined
                                    ? (drugsByGroupAndSubgroup[drugsCacheKey] ??
                                      [])
                                    : [];
                                const isDrugsLoading =
                                  drugsCacheKey !== undefined &&
                                  loadingDrugKeys.has(drugsCacheKey);

                                const defaultMapping =
                                  defaultMappingBySupplyRequestId.get(item.id);

                                const mappingSources: {
                                  mapping: ProductMapping;
                                  heading: string;
                                }[] = defaultMapping
                                  ? [
                                      {
                                        mapping: defaultMapping,
                                        heading: t("default_mapping"),
                                      },
                                    ]
                                  : [];
                                const suggestionOption = (
                                  source: (typeof mappingSources)[number],
                                  label: string,
                                ) => ({
                                  label,
                                  value: `${SUGGESTION_OPTION_PREFIX}${source.mapping.id}`,
                                  group: source.heading,
                                });

                                const suggestionFromOptionValue = (
                                  value: string,
                                ) =>
                                  value.startsWith(SUGGESTION_OPTION_PREFIX)
                                    ? mappingSources.find(
                                        (source) =>
                                          `${SUGGESTION_OPTION_PREFIX}${source.mapping.id}` ===
                                          value,
                                      )?.mapping
                                    : undefined;

                                const appliedSuggestion = selectedDrugId
                                  ? mappingSources.find(
                                      (source) =>
                                        source.mapping.eaushadhi_drug_details
                                          .brand_id === selectedDrugId,
                                    )?.mapping
                                  : undefined;
                                const appliedSuggestionOptionValue =
                                  appliedSuggestion &&
                                  `${SUGGESTION_OPTION_PREFIX}${appliedSuggestion.id}`;

                                const applySuggestion = (
                                  mapping: ProductMapping,
                                ) => {
                                  const drug = mapping.eaushadhi_drug_details;
                                  const groupId = parseLookupId(drug.group_id);
                                  const subgroupId = parseLookupId(
                                    drug.sub_group_id,
                                  );
                                  setSelectedGroupBySupplyRequestId((prev) => ({
                                    ...prev,
                                    [item.id]: groupId,
                                  }));
                                  setSelectedSubgroupBySupplyRequestId(
                                    (prev) => ({
                                      ...prev,
                                      [item.id]: subgroupId,
                                    }),
                                  );
                                  setSelectedDrugs((prev) => ({
                                    ...prev,
                                    [item.id]: drug,
                                  }));
                                  if (groupId !== undefined) {
                                    ensureSubgroupsLoaded(groupId);
                                    ensureDrugsLoaded(groupId, subgroupId);
                                  }
                                };

                                const groupAutocompleteOptions = [
                                  ...mappingSources
                                    .map((source) => {
                                      const groupId = parseLookupId(
                                        source.mapping.eaushadhi_drug_details
                                          .group_id,
                                      );
                                      return groupId === undefined
                                        ? undefined
                                        : suggestionOption(
                                            source,
                                            groupLabel(groupId),
                                          );
                                    })
                                    .filter((option) => !!option),
                                  ...(lookupGroupsData ?? []).map((group) => ({
                                    label: group.hststrGroupName,
                                    value: String(group.hstnumGroupId),
                                    group: t("dvdms_groups"),
                                  })),
                                ];
                                if (
                                  selectedGroupId !== undefined &&
                                  !groupAutocompleteOptions.some(
                                    (option) =>
                                      option.value === String(selectedGroupId),
                                  )
                                ) {
                                  groupAutocompleteOptions.push({
                                    label: groupLabel(selectedGroupId),
                                    value: String(selectedGroupId),
                                    group: t("dvdms_groups"),
                                  });
                                }

                                const subgroupAutocompleteOptions = [
                                  ...mappingSources
                                    .map((source) => {
                                      const drug =
                                        source.mapping.eaushadhi_drug_details;
                                      const groupId = parseLookupId(
                                        drug.group_id,
                                      );
                                      const subgroupId = parseLookupId(
                                        drug.sub_group_id,
                                      );
                                      return groupId === undefined ||
                                        subgroupId === undefined
                                        ? undefined
                                        : suggestionOption(
                                            source,
                                            subgroupLabel(groupId, subgroupId),
                                          );
                                    })
                                    .filter((option) => !!option),
                                  ...subgroupOptions.map((subgroup) => ({
                                    label: subgroup.hststrSubgroupName,
                                    value: String(subgroup.hstnumSubgroupId),
                                    group: t("dvdms_subgroups"),
                                  })),
                                ];
                                if (
                                  selectedSubgroupId !== undefined &&
                                  !subgroupAutocompleteOptions.some(
                                    (option) =>
                                      option.value ===
                                      String(selectedSubgroupId),
                                  )
                                ) {
                                  subgroupAutocompleteOptions.push({
                                    label:
                                      selectedGroupId !== undefined
                                        ? subgroupLabel(
                                            selectedGroupId,
                                            selectedSubgroupId,
                                          )
                                        : String(selectedSubgroupId),
                                    value: String(selectedSubgroupId),
                                    group: t("dvdms_subgroups"),
                                  });
                                }

                                const drugAutocompleteOptions = [
                                  ...mappingSources.map((source) =>
                                    suggestionOption(
                                      source,
                                      source.mapping.eaushadhi_drug_details
                                        .name,
                                    ),
                                  ),
                                  ...catalogDrugOptions.map((drug) => ({
                                    label: drug.hststr_item_name,
                                    value: String(drug.hstnum_itembrand_id),
                                    group: t("dvdms_drugs"),
                                  })),
                                ];
                                if (
                                  selectedDrugId &&
                                  !drugAutocompleteOptions.some(
                                    (option) => option.value === selectedDrugId,
                                  )
                                ) {
                                  drugAutocompleteOptions.push({
                                    label:
                                      selectedDrugs[item.id]?.name ??
                                      selectedDrugId,
                                    value: selectedDrugId,
                                    group: t("dvdms_drugs"),
                                  });
                                }

                                const handleGroupChange = (value: string) => {
                                  const suggestion =
                                    suggestionFromOptionValue(value);
                                  if (suggestion) {
                                    applySuggestion(suggestion);
                                    return;
                                  }
                                  const groupId = value
                                    ? Number(value)
                                    : undefined;
                                  setSelectedGroupBySupplyRequestId((prev) => ({
                                    ...prev,
                                    [item.id]: groupId,
                                  }));
                                  setSelectedSubgroupBySupplyRequestId(
                                    (prev) => ({
                                      ...prev,
                                      [item.id]: undefined,
                                    }),
                                  );
                                  setSelectedDrugs((prev) => ({
                                    ...prev,
                                    [item.id]: undefined,
                                  }));
                                  if (groupId !== undefined)
                                    ensureSubgroupsLoaded(groupId);
                                };

                                const handleSubgroupChange = (
                                  value: string,
                                ) => {
                                  const suggestion =
                                    suggestionFromOptionValue(value);
                                  if (suggestion) {
                                    applySuggestion(suggestion);
                                    return;
                                  }
                                  if (selectedGroupId === undefined) return;
                                  const subgroupId = value
                                    ? Number(value)
                                    : undefined;
                                  setSelectedSubgroupBySupplyRequestId(
                                    (prev) => ({
                                      ...prev,
                                      [item.id]: subgroupId,
                                    }),
                                  );
                                  setSelectedDrugs((prev) => ({
                                    ...prev,
                                    [item.id]: undefined,
                                  }));
                                  ensureDrugsLoaded(
                                    selectedGroupId,
                                    subgroupId,
                                  );
                                };

                                const handleCatalogDrugChange = (
                                  value: string,
                                ) => {
                                  if (!value) {
                                    setSelectedDrugs((prev) => ({
                                      ...prev,
                                      [item.id]: undefined,
                                    }));
                                    return;
                                  }
                                  const suggestion =
                                    suggestionFromOptionValue(value);
                                  if (suggestion) {
                                    applySuggestion(suggestion);
                                    return;
                                  }
                                  const drug = catalogDrugOptions.find(
                                    (option) =>
                                      String(option.hstnum_itembrand_id) ===
                                      value,
                                  );
                                  if (!drug) return;
                                  setSelectedDrugs((prev) => ({
                                    ...prev,
                                    [item.id]: lookupDrugToSelection(drug),
                                  }));
                                };

                                return (
                                  <TableRow key={item.id}>
                                    <TableCell className="align-top whitespace-normal break-words">
                                      <div className="text-xs text-gray-500 mb-3">
                                        {" "}
                                      </div>
                                      {item.item.name}
                                      <div className="text-xs text-gray-500 mt-1">
                                        {" "}
                                      </div>
                                    </TableCell>
                                    <TableCell className="align-top whitespace-normal break-words">
                                      <div className="text-xs text-gray-500 mb-3">
                                        {" "}
                                      </div>
                                      {item.item.category?.title ?? "—"}
                                      <div className="text-xs text-gray-500 mt-1">
                                        {" "}
                                      </div>
                                    </TableCell>
                                    <TableCell className="align-top whitespace-normal">
                                      <div className="text-xs text-gray-500 mb-3">
                                        {" "}
                                      </div>
                                      <span className="whitespace-nowrap">
                                        {formatQuantity(item.quantity)}
                                      </span>{" "}
                                      <span className="break-words">
                                        {item.item.base_unit?.display}
                                      </span>
                                      <div className="text-xs text-gray-500 mt-1">
                                        {" "}
                                      </div>
                                    </TableCell>
                                    {isViewOnlyStatus ? (
                                      <>
                                        <TableCell className="align-top">
                                          <div className="text-xs text-gray-500 mb-3">
                                            {" "}
                                          </div>
                                          <div className="whitespace-normal break-words">
                                            {readOnlyGroupId !== undefined
                                              ? groupLabel(readOnlyGroupId)
                                              : formatLookupId(
                                                  readOnlyDrug?.group_id,
                                                )}
                                          </div>
                                          <div className="text-xs text-gray-500 mt-1">
                                            {readOnlyGroupId !== undefined
                                              ? `${t("group_id")}: ${readOnlyGroupId}`
                                              : " "}
                                          </div>
                                        </TableCell>
                                        <TableCell className="align-top">
                                          <div className="text-xs text-gray-500 mb-3">
                                            {" "}
                                          </div>
                                          {/* DVDMS sends "0" for no subgroup. */}
                                          <div className="whitespace-normal break-words">
                                            {readOnlyGroupId !== undefined &&
                                            readOnlySubgroupId !== undefined
                                              ? subgroupLabel(
                                                  readOnlyGroupId,
                                                  readOnlySubgroupId,
                                                )
                                              : "—"}
                                          </div>
                                          <div className="text-xs text-gray-500 mt-1">
                                            {readOnlySubgroupId !== undefined
                                              ? `${t("sub_group_id")}: ${readOnlySubgroupId}`
                                              : " "}
                                          </div>
                                        </TableCell>
                                        <TableCell className="align-top">
                                          <div className="text-xs text-gray-500 mb-3">
                                            {" "}
                                          </div>
                                          <div
                                            className="whitespace-normal break-words"
                                            title={readOnlyDrug?.name}
                                          >
                                            {readOnlyDrug?.name ?? "—"}
                                          </div>
                                          <div className="text-xs text-gray-500 mt-1">
                                            {readOnlyDrug
                                              ? `${t("drug_id")}: ${readOnlyDrug.id}`
                                              : " "}
                                          </div>
                                        </TableCell>
                                      </>
                                    ) : (
                                      <>
                                        <TableCell className="align-top">
                                          <div className="text-xs text-gray-500 mb-3">
                                            {" "}
                                          </div>
                                          <div className="w-full min-w-0">
                                            <Autocomplete
                                              className="h-8 w-full"
                                              value={
                                                selectedGroupId !== undefined
                                                  ? String(selectedGroupId)
                                                  : ""
                                              }
                                              selectedOptionValue={
                                                appliedSuggestionOptionValue
                                              }
                                              onChange={handleGroupChange}
                                              onOpenChange={(open) => {
                                                if (open) ensureGroupsLoaded();
                                              }}
                                              isLoading={isLookupGroupsLoading}
                                              disabled={!institute?.id}
                                              placeholder="—"
                                              inputPlaceholder={t(
                                                "search_group",
                                              )}
                                              noOptionsMessage={t(
                                                "no_groups_found",
                                              )}
                                              options={groupAutocompleteOptions}
                                            />
                                          </div>
                                          <div className="text-xs text-gray-500 mt-1">
                                            {selectedGroupId !== undefined
                                              ? `${t("group_id")}: ${selectedGroupId}`
                                              : " "}
                                          </div>
                                        </TableCell>
                                        <TableCell className="align-top">
                                          <div className="text-xs text-gray-500 mb-3">
                                            {" "}
                                          </div>
                                          <div className="w-full min-w-0">
                                            <Autocomplete
                                              className="h-8 w-full"
                                              value={
                                                selectedSubgroupId !== undefined
                                                  ? String(selectedSubgroupId)
                                                  : ""
                                              }
                                              selectedOptionValue={
                                                appliedSuggestionOptionValue
                                              }
                                              onChange={handleSubgroupChange}
                                              onOpenChange={(open) => {
                                                if (
                                                  open &&
                                                  selectedGroupId !== undefined
                                                )
                                                  ensureSubgroupsLoaded(
                                                    selectedGroupId,
                                                  );
                                              }}
                                              isLoading={isSubgroupsLoading}
                                              disabled={
                                                selectedGroupId === undefined
                                              }
                                              placeholder="—"
                                              inputPlaceholder={t(
                                                "search_subgroup",
                                              )}
                                              noOptionsMessage={t(
                                                "no_subgroups_found",
                                              )}
                                              options={
                                                subgroupAutocompleteOptions
                                              }
                                            />
                                          </div>
                                          <div className="text-xs text-gray-500 mt-1">
                                            {selectedSubgroupId !== undefined
                                              ? `${t("sub_group_id")}: ${selectedSubgroupId}`
                                              : " "}
                                          </div>
                                        </TableCell>
                                        <TableCell className="align-top">
                                          <div className="text-xs text-gray-500 mb-3">
                                            {" "}
                                          </div>
                                          <div className="w-full min-w-0">
                                            <Autocomplete
                                              className="h-8 w-full"
                                              value={selectedDrugId}
                                              selectedOptionValue={
                                                appliedSuggestionOptionValue
                                              }
                                              onChange={handleCatalogDrugChange}
                                              onOpenChange={(open) => {
                                                if (
                                                  open &&
                                                  selectedGroupId !== undefined
                                                )
                                                  ensureDrugsLoaded(
                                                    selectedGroupId,
                                                    selectedSubgroupId,
                                                  );
                                              }}
                                              isLoading={isDrugsLoading}
                                              disabled={
                                                selectedGroupId === undefined
                                              }
                                              placeholder="—"
                                              inputPlaceholder={t(
                                                "search_drug",
                                              )}
                                              noOptionsMessage={t(
                                                "no_drugs_found",
                                              )}
                                              options={drugAutocompleteOptions}
                                            />
                                          </div>
                                          <div className="text-xs text-gray-500 mt-1">
                                            {selectedDrugs[item.id]?.id
                                              ? `${t("drug_id")}: ${selectedDrugs[item.id]?.id}`
                                              : " "}
                                          </div>
                                        </TableCell>
                                      </>
                                    )}
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>

                          {((isDraftStatus && !hasSavedOnce) ||
                            isEditingItems) && (
                            <div className="flex justify-end">
                              <Button
                                type="button"
                                onClick={() =>
                                  handleSupplyDeliveryAction("save")
                                }
                                disabled={
                                  saveItemsMutation.isPending ||
                                  hasUnselectedDrug
                                }
                              >
                                {t("save")}
                                <ShortcutBadge actionId="submit-action" />
                              </Button>
                            </div>
                          )}
                        </>
                      ) : (
                        <EmptyState
                          title={t("no_items_found")}
                          icon={<Box className="text-primary size-6" />}
                        />
                      )}

                      {isApprovable &&
                        hasSavedOnce &&
                        hasMoreSupplyRequests && (
                          <div className="flex justify-center">
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() =>
                                loadBalanceSupplyRequestsMutation.mutate()
                              }
                              disabled={
                                loadBalanceSupplyRequestsMutation.isPending
                              }
                            >
                              {t("show_balance_products")}
                            </Button>
                          </div>
                        )}

                      {isPendingStatus && !isEditingItems && (
                        <div className="flex flex-col sm:flex-row gap-3 justify-between bg-white p-4 sm:items-center border border-gray-200 rounded-md">
                          <div className="flex flex-col gap-2">
                            <p className="font-bold">
                              {t("confirm_and_send_to_dvdms")}
                            </p>
                            <span className="text-sm text-gray-500">
                              {t("confirm_and_send_to_dvdms_description")}
                            </span>
                          </div>
                          <div className="flex flex-col-reverse sm:flex-row gap-2 shrink-0">
                            <Button
                              type="button"
                              className="w-full sm:w-auto"
                              onClick={() =>
                                approveRecordOrderMutation.mutate()
                              }
                              disabled={
                                !recordItemOrdersData ||
                                !recordItemOrdersData?.results?.length ||
                                approveRecordOrderMutation.isPending
                              }
                            >
                              {t("send_order_to_dvdms")}
                              <ShortcutBadge actionId="link-order-eaushadhi" />
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ),
            },
            "dvdms-issues": {
              label: t("issues_from_eaushadhi"),
              component: (
                <Card className="border-none rounded-lg">
                  <CardContent className="space-y-4 p-4">
                    <div>
                      <h3 className="text-base font-semibold text-gray-950">
                        {t("issues_from_eaushadhi")}
                      </h3>
                      <p className="text-sm text-gray-500">
                        {t("issues_from_eaushadhi_description")}
                      </p>
                    </div>

                    {isIssuesLoading ? (
                      <TableSkeleton count={3} />
                    ) : dvdmsIssues.length > 0 ? (
                      <DvdmsIssuesTable
                        facilityId={facilityId}
                        locationId={locationId}
                        instituteId={institute?.id}
                        recordOrder={recordOrder}
                        issues={dvdmsIssues}
                        recordBasePath={recordBasePath}
                      />
                    ) : isAwaitingFirstIssue &&
                      fetchInwardsMutation.isPending ? (
                      <EmptyState
                        icon={
                          <Loader2Icon className="text-primary size-6 animate-spin" />
                        }
                        title={t("fetching_issues")}
                        description={t("fetching_issues_description")}
                      />
                    ) : (
                      <EmptyState
                        icon={<Inbox className="text-primary size-6" />}
                        title={t("no_issues_found")}
                        description={t("no_issues_found_description")}
                      />
                    )}
                  </CardContent>
                </Card>
              ),
            },
            "order-summary": {
              label: t("order_summary"),
              component: (
                <Card className="border-none rounded-lg">
                  <CardContent className="space-y-4 p-4">
                    <div>
                      <h3 className="text-base font-semibold text-gray-950">
                        {t("order_summary")}
                      </h3>
                      <p className="text-sm text-gray-500">
                        {t("order_summary_description")}
                      </p>
                    </div>

                    <OrderSummaryTable
                      facilityId={facilityId}
                      requestOrderId={requestOrderId}
                    />
                  </CardContent>
                </Card>
              ),
            },
          }}
          currentTab={currentTab}
          onTabChange={setCurrentTab}
        />
      </div>
    </div>
  );
};

export default RequestOrderShowPage;
