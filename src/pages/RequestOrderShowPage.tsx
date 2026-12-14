import { useNavigate } from "@/lib/navigation";
import { FC, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  MAX_REQUESTS_PER_SUPER_BATCH,
  TERMINAL_RECORD_ORDER_STATUSES,
} from "@/lib/constants";
import {
  careExternalOrderPrintPath,
  dvdmsBasePath,
  dvdmsRecordPath,
} from "@/lib/paths";
import { chunk, cn, parseLookupId } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import IssueChangedDialog, {
  IssueChangedStage,
} from "@/components/IssueChangedDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { NavTabs } from "@/components/ui/nav-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ShortcutBadge } from "@/components/keyboardShortcutComponents";
import { TableSkeleton } from "@/components/SkeletonLoading";
import BackButton from "@/components/BackButton";
import DvdmsIssuesTable from "@/components/DvdmsIssuesTable";
import OrderSummaryTable from "@/components/OrderSummaryTable";
import RequestedItemRow, {
  CatalogDrugs,
  RowSelection,
  toCatalogDrugs,
} from "@/components/RequestedItemRow";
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
  DvdmsErrorCode,
  dvdmsErrorKey,
  isRecordDeliveryReceived,
  toDvdmsIndentStatusKey,
} from "@/types/recordOrder";
import { SupplyRequest } from "@/types/supplyRequest";
import {
  SuperBatchRequestItem,
  SuperBatchResponseItem,
} from "@/types/superBatch";
import { DvdmsLookupGroup, DvdmsLookupSubgroup } from "@/types/dvdmsLookup";
import { listAllBatched } from "@/lib/listAllBatched";
import useDvdmsPermissions from "@/hooks/useDvdmsPermissions";
import useRecordInwardDeliveries from "@/hooks/useRecordInwardDeliveries";

type RequestOrderShowPageProps = {
  facilityId: string;
  locationId: string;
  requestOrderId: string;
  recordOrderId: string;
};

const DVDMS_SUBMISSION_POLL_INTERVAL_MS = 5_000;
const DVDMS_SUBMISSION_POLL_WINDOW_MS = 2 * 60 * 1_000;

const drugsKey = (groupId: number, subgroupId?: number) =>
  `${groupId}:${subgroupId ?? ""}`;

const subgroupKey = (groupId: number, subgroupId: number) =>
  `${groupId}:${subgroupId}`;

const listAllRecordOrderProductMappings = (
  instituteId: string,
  recordOrderId: string,
) =>
  listAllBatched({
    url: apis.recordOrderProductMappings.path(instituteId, recordOrderId),
    params: { ordering: "-created_date" },
    fetchFirstPage: (params) =>
      apis.recordOrderProductMappings.list(instituteId, recordOrderId, params),
    getKey: (mapping) =>
      `${mapping.supply_request.id}:${mapping.product_mapping?.id ?? ""}`,
  });

const NO_ITEMS: SupplyRequest[] = [];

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
  const navigate = useNavigate();
  useShortcutSubContext("facility:inventory");
  const queryClient = useQueryClient();
  const { canManage } = useDvdmsPermissions(facilityId);

  const recordBasePath = dvdmsRecordPath(
    facilityId,
    locationId,
    requestOrderId,
    recordOrderId,
  );

  const [currentTab, setCurrentTab] = useState<
    "requested-items" | "dvdms-issues" | "order-summary"
  >("requested-items");

  const [selections, setSelections] = useState<Record<string, RowSelection>>(
    {},
  );
  const setSelection = useCallback(
    (itemId: string, selection: RowSelection) =>
      setSelections((prev) => ({ ...prev, [itemId]: selection })),
    [],
  );
  const [subgroupsByGroupId, setSubgroupsByGroupId] = useState<
    Record<number, DvdmsLookupSubgroup[]>
  >({});
  const [drugsByGroupAndSubgroup, setDrugsByGroupAndSubgroup] = useState<
    Record<string, CatalogDrugs>
  >({});

  const { data: order, isLoading } = useQuery({
    queryKey: ["dvdms_request_order", facilityId, requestOrderId],
    queryFn: () => apis.requestOrders.retrieve(facilityId, requestOrderId),
  });

  const { data: supplyRequests, isLoading: isSupplyRequestsLoading } = useQuery(
    {
      queryKey: ["dvdms_supply_requests", requestOrderId],
      queryFn: () =>
        listAllBatched({
          url: apis.supplyRequests.path,
          params: { order: requestOrderId, ordering: "-created_date" },
          fetchFirstPage: apis.supplyRequests.list,
          getKey: (item) => item.id,
        }),
    },
  );
  const tableItems = supplyRequests ?? NO_ITEMS;

  const [hasSavedOnce, setHasSavedOnce] = useState(false);
  // Reopens a saved (pending) order's drug mapping before it is sent.
  const [isEditingItems, setIsEditingItems] = useState(false);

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
    recordOrderId,
  ];

  const { data: recordItems } = useQuery({
    queryKey: recordItemOrdersQueryKey,
    queryFn: () =>
      listAllBatched({
        url: apis.item.path(institute!.id, recordOrderId),
        params: { ordering: "-created_date" },
        fetchFirstPage: (params) =>
          apis.item.list(institute!.id, recordOrderId, params),
        getKey: (item) => item.id,
      }),
    enabled: !!institute?.id,
  });

  const { data: productMappings } = useQuery({
    queryKey: ["dvdms_product_mappings", institute?.id, recordOrderId],
    queryFn: () =>
      listAllRecordOrderProductMappings(institute!.id, recordOrderId),
    enabled: !!institute?.id,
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

  const deliveryOrderIds = [
    ...new Set(
      [...deliveriesByInwardId.values()]
        .flat()
        .map((delivery) => delivery.delivery_order.id),
    ),
  ];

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

  const existingItemBySupplyRequestId = useMemo(
    () =>
      new Map(
        (recordItems ?? []).map((item) => [item.supply_request.id, item]),
      ),
    [recordItems],
  );

  const defaultMappingBySupplyRequestId = useMemo(
    () =>
      new Map(
        (productMappings ?? [])
          .filter((mapping) => mapping.product_mapping)
          .map((mapping) => [
            mapping.supply_request.id,
            mapping.product_mapping!,
          ]),
      ),
    [productMappings],
  );

  const suggestedDrugBySupplyRequestId = useMemo(
    () =>
      new Map(
        [...defaultMappingBySupplyRequestId].map(([id, mapping]) => [
          id,
          mapping.eaushadhi_drug_details,
        ]),
      ),
    [defaultMappingBySupplyRequestId],
  );

  const [lookupGroupsData, setLookupGroupsData] = useState<
    DvdmsLookupGroup[] | undefined
  >(undefined);
  const [isLookupGroupsLoading, setIsLookupGroupsLoading] = useState(false);

  const [hasLookupGroupsFailed, setHasLookupGroupsFailed] = useState(false);
  const [failedSubgroupGroupIds, setFailedSubgroupGroupIds] = useState<
    Set<number>
  >(new Set());

  const [loadingSubgroupGroupIds, setLoadingSubgroupGroupIds] = useState<
    Set<number>
  >(new Set());
  const [loadingDrugKeys, setLoadingDrugKeys] = useState<Set<string>>(
    new Set(),
  );

  // The loaders below are shared by memoised rows, so their identity must not
  // change; they read what is already loaded through this ref instead.
  const loadedLookups = useRef({
    groups: lookupGroupsData,
    subgroups: subgroupsByGroupId,
    drugs: drugsByGroupAndSubgroup,
  });
  useEffect(() => {
    loadedLookups.current = {
      groups: lookupGroupsData,
      subgroups: subgroupsByGroupId,
      drugs: drugsByGroupAndSubgroup,
    };
  });
  const inFlightLookups = useRef(new Set<string>());
  const instituteId = institute?.id;

  const ensureGroupsLoaded = useCallback(async () => {
    const inFlightKey = "groups";
    if (
      !instituteId ||
      loadedLookups.current.groups ||
      inFlightLookups.current.has(inFlightKey)
    )
      return;
    inFlightLookups.current.add(inFlightKey);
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
      inFlightLookups.current.delete(inFlightKey);
      setIsLookupGroupsLoading(false);
    }
  }, [instituteId, queryClient]);

  const ensureSubgroupsLoaded = useCallback(
    async (groupId: number) => {
      const inFlightKey = `subgroups:${groupId}`;
      if (
        !instituteId ||
        loadedLookups.current.subgroups[groupId] ||
        inFlightLookups.current.has(inFlightKey)
      )
        return;
      inFlightLookups.current.add(inFlightKey);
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
        inFlightLookups.current.delete(inFlightKey);
        setLoadingSubgroupGroupIds((prev) => {
          const next = new Set(prev);
          next.delete(groupId);
          return next;
        });
      }
    },
    [instituteId, queryClient],
  );

  const ensureDrugsLoaded = useCallback(
    async (groupId: number, subgroupId?: number) => {
      if (!instituteId) return;
      const key = drugsKey(groupId, subgroupId);
      const inFlightKey = `drugs:${key}`;
      if (
        loadedLookups.current.drugs[key] ||
        inFlightLookups.current.has(inFlightKey)
      )
        return;
      inFlightLookups.current.add(inFlightKey);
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
        setDrugsByGroupAndSubgroup((prev) => ({
          ...prev,
          [key]: toCatalogDrugs(data),
        }));
      } finally {
        inFlightLookups.current.delete(inFlightKey);
        setLoadingDrugKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [instituteId, queryClient],
  );

  const drugsNeedingLookupNames = useMemo(
    () => [
      ...(recordItems ?? []).map((item) => item.drug),
      ...(productMappings ?? []).flatMap((mapping) =>
        mapping.product_mapping
          ? [mapping.product_mapping.eaushadhi_drug_details]
          : [],
      ),
    ],
    [recordItems, productMappings],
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
    if (hasGroupIdsNeedingNames || recordOrder?.status === "draft")
      ensureGroupsLoaded();
    groupIdsNeedingSubgroupNames.forEach((groupId) =>
      ensureSubgroupsLoaded(groupId),
    );
  }, [
    institute?.id,
    hasGroupIdsNeedingNames,
    recordOrder?.status,
    groupIdsNeedingSubgroupNames,
    ensureGroupsLoaded,
    ensureSubgroupsLoaded,
  ]);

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

  const baseGroupOptions = useMemo(
    () =>
      (lookupGroupsData ?? []).map((group) => ({
        label: group.hststrGroupName,
        value: String(group.hstnumGroupId),
      })),
    [lookupGroupsData],
  );

  const groupLabel = useCallback(
    (groupId: number) => groupNameById.get(groupId) ?? String(groupId),
    [groupNameById],
  );

  const subgroupLabel = useCallback(
    (groupId: number, subgroupId: number) =>
      subgroupNameById.get(subgroupKey(groupId, subgroupId)) ??
      String(subgroupId),
    [subgroupNameById],
  );

  const isLookupNamesLoading =
    (hasGroupIdsNeedingNames && !lookupGroupsData && !hasLookupGroupsFailed) ||
    groupIdsNeedingSubgroupNames.some(
      (groupId) =>
        !subgroupsByGroupId[groupId] && !failedSubgroupGroupIds.has(groupId),
    );

  const isRequestedItemsLoading =
    isSupplyRequestsLoading ||
    isInstitutePending ||
    (isRecordOrderEnabled && isRecordOrderPending) ||
    (!!institute?.id && (!recordItems || !productMappings)) ||
    isLookupNamesLoading;

  useEffect(() => {
    setSelections((prev) => {
      let next = prev;
      tableItems.forEach((item) => {
        const current = prev[item.id];
        const drug =
          existingItemBySupplyRequestId.get(item.id)?.drug ??
          suggestedDrugBySupplyRequestId.get(item.id);
        const groupId = parseLookupId(drug?.group_id);
        const subgroupId = parseLookupId(drug?.sub_group_id);
        const patch: RowSelection = {};
        if (!current?.drug && drug) patch.drug = drug;
        if (current?.groupId === undefined && groupId !== undefined)
          patch.groupId = groupId;
        if (current?.subgroupId === undefined && subgroupId !== undefined)
          patch.subgroupId = subgroupId;
        if (Object.keys(patch).length === 0) return;
        if (next === prev) next = { ...prev };
        next[item.id] = { ...current, ...patch };
      });
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableItems, recordItems, productMappings]);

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
            selections[item.id]?.drug &&
            !existingItemBySupplyRequestId.has(item.id),
        )
        .map((item) => ({
          url: apis.item.path(instituteId, recordOrderId),
          method: HttpMethod.POST,
          body: {
            supply_request: item.id,
            drug_id: selections[item.id]!.drug!.id,
          },
          reference_id: `item-${item.id}`,
        }));

      tableItems.forEach((item) => {
        const existingItem = existingItemBySupplyRequestId.get(item.id);
        const drug = selections[item.id]?.drug;
        if (!existingItem || !drug || existingItem.drug?.id === drug.id) return;
        itemRequests.push({
          url: `${apis.item.path(instituteId, recordOrderId)}${existingItem.id}/`,
          method: HttpMethod.PATCH,
          body: { drug_id: drug.id },
          reference_id: `item-${item.id}`,
        });
      });

      for (const requests of chunk(
        itemRequests,
        MAX_REQUESTS_PER_SUPER_BATCH,
      )) {
        await apis.superBatch.create({ requests });
      }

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
      queryClient.invalidateQueries({ queryKey: recordItemOrdersQueryKey });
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

  const [issueChangedStage, setIssueChangedStage] =
    useState<IssueChangedStage | null>(null);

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
        queryKey: ["dvdms_record_inward_detail"],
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

  const hasUnselectedDrug = tableItems.some(
    (item) => !selections[item.id]?.drug,
  );

  if (isLoading) {
    return (
      <div className="md:px-6 py-4 space-y-4 min-w-0">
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
    <div className="md:px-6 py-4 space-y-4 min-w-0">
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
                {order.destination.name}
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
                  "summary",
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
                      onSuccess: (result) =>
                        result.issue_changed
                          ? setIssueChangedStage("before_completion")
                          : toast.success(t("eaushadhi_status_synced")),
                      onError: (error) =>
                        (error as { data?: { code?: string } }).data?.code ===
                        DvdmsErrorCode.issueChangedAfterCompletion
                          ? setIssueChangedStage("after_completion")
                          : toast.error(t("eaushadhi_status_sync_failed")),
                    })
              }
              disabled={
                !canManage ||
                fetchInwardsMutation.isPending ||
                isRefreshingInwards
              }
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
              disabled={!canManage || retryRecordOrderMutation.isPending}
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
                {order.destination.name}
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
                {isSupplyRequestsLoading ? (
                  <Skeleton className="h-7 w-20" />
                ) : (
                  `${tableItems.length} ${t("items")}`
                )}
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

      <div className="pb-4">
        <NavTabs
          className="w-full mt-2"
          tabContentClassName="mt-2"
          tabs={{
            "requested-items": {
              label: t("requested_items"),
              keepMounted: true,
              component: (
                <div className="section space-y-3">
                  <div>
                    <h3 className="text-base font-semibold text-gray-950">
                      {t("drug_list_mapping")}
                    </h3>
                    <p className="text-sm text-gray-500">
                      {t("drug_list_mapping_description")}
                    </p>
                  </div>

                  {isRequestedItemsLoading ? (
                    <TableSkeleton count={5} />
                  ) : tableItems.length > 0 ? (
                    <>
                      <Table
                        columnBorders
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
                            const selection = selections[item.id];
                            const groupId = selection?.groupId;
                            const drugsCacheKey =
                              groupId !== undefined
                                ? drugsKey(groupId, selection?.subgroupId)
                                : undefined;
                            return (
                              <RequestedItemRow
                                key={item.id}
                                item={item}
                                isViewOnly={isViewOnlyStatus}
                                instituteReady={!!institute?.id}
                                selection={selection}
                                existingDrug={
                                  existingItemBySupplyRequestId.get(item.id)
                                    ?.drug
                                }
                                defaultMapping={defaultMappingBySupplyRequestId.get(
                                  item.id,
                                )}
                                baseGroupOptions={baseGroupOptions}
                                subgroups={
                                  groupId !== undefined
                                    ? subgroupsByGroupId[groupId]
                                    : undefined
                                }
                                catalog={
                                  drugsCacheKey !== undefined
                                    ? drugsByGroupAndSubgroup[drugsCacheKey]
                                    : undefined
                                }
                                isGroupsLoading={isLookupGroupsLoading}
                                isSubgroupsLoading={
                                  groupId !== undefined &&
                                  loadingSubgroupGroupIds.has(groupId)
                                }
                                isDrugsLoading={
                                  drugsCacheKey !== undefined &&
                                  loadingDrugKeys.has(drugsCacheKey)
                                }
                                groupLabel={groupLabel}
                                subgroupLabel={subgroupLabel}
                                onSelectionChange={setSelection}
                                ensureGroupsLoaded={ensureGroupsLoaded}
                                ensureSubgroupsLoaded={ensureSubgroupsLoaded}
                                ensureDrugsLoaded={ensureDrugsLoaded}
                              />
                            );
                          })}
                        </TableBody>
                      </Table>

                      {((isDraftStatus && !hasSavedOnce) || isEditingItems) && (
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            onClick={() => handleSupplyDeliveryAction("save")}
                            disabled={
                              saveItemsMutation.isPending || hasUnselectedDrug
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
                          onClick={() => approveRecordOrderMutation.mutate()}
                          disabled={
                            !canManage ||
                            !supplyRequests ||
                            !recordItems ||
                            recordItems.length === 0 ||
                            recordItems.length < tableItems.length ||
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
              ),
            },
            "dvdms-issues": {
              label: t("issues_from_eaushadhi"),
              component: (
                <div className="section space-y-3">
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
                  ) : isAwaitingFirstIssue && fetchInwardsMutation.isPending ? (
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
                </div>
              ),
            },
            "order-summary": {
              label: t("order_summary"),
              component: (
                <div className="section space-y-3">
                  <div>
                    <h3 className="text-base font-semibold text-gray-950">
                      {t("order_summary")}
                    </h3>
                    <p className="text-sm text-gray-500">
                      {t("order_summary_description")}
                    </p>
                  </div>

                  <OrderSummaryTable
                    requestOrderId={requestOrderId}
                    deliveryOrderIds={deliveryOrderIds}
                    isDeliveryOrdersLoading={isInwardsLoading}
                  />
                </div>
              ),
            },
          }}
          currentTab={currentTab}
          onTabChange={setCurrentTab}
        />
      </div>
      <IssueChangedDialog
        stage={issueChangedStage}
        onClose={() => setIssueChangedStage(null)}
      />
    </div>
  );
};

export default RequestOrderShowPage;
