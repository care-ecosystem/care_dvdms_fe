import { FC, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  FieldArrayWithId,
  FieldError,
  FieldErrors,
  Resolver,
  UseFormReturn,
  useFieldArray,
  useForm,
} from "react-hook-form";
import { ChevronLeftIcon, Edit, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import type { TFunction } from "i18next";
import { z } from "zod";

import { apis } from "@/apis";
import { listAllBatched } from "@/lib/listAllBatched";
import {
  BatchError,
  performBatchRequest,
  performSuperBatchRequest,
} from "@/apis/query";
import { HttpMethod, PaginatedResponse } from "@/apis/types";
import {
  ACKNOWLEDGEMENT_POLL_INTERVAL_MS,
  I18N_NAMESPACE,
  LIST_FETCH_LIMIT,
  MAX_REQUESTS_PER_BATCH,
  MAX_REQUESTS_PER_SUPER_BATCH,
} from "@/lib/constants";
import { dvdmsRecordPath } from "@/lib/paths";
import {
  chunk,
  cn,
  formatDate,
  toDateInputValue,
  toLocalDateInputValue,
  toQuantity,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import IssueChangedDialog from "@/components/IssueChangedDialog";
import useIssueChangedStage from "@/hooks/useIssueChangedStage";
import { Form } from "@/components/ui/form";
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
import BackButton from "@/components/BackButton";
import DeliveryItemRow from "@/components/DeliveryItemRow";
import useDvdmsUnits, { packSizeOf } from "@/hooks/useDvdmsUnits";
import DvdmsIssueStatusBadge from "@/components/DvdmsIssueStatusBadge";
import {
  ShortcutProvider,
  useShortcutSubContext,
} from "@/context/ShortcutContext";
import {
  DeliveryItemFormValues,
  DeliveryItemsFormValues,
  createEmptyDeliveryItem,
} from "@/types/deliveryItemForm";
import {
  DeliveryOrderStatus,
  FINALISED_DELIVERY_ORDER_STATUSES,
} from "@/types/deliveryOrder";
import { Product, ProductStatus } from "@/types/inventory";
import { ProductKnowledge } from "@/types/productKnowledge";
import { DvdmsProductMapping } from "@/types/productMapping";
import {
  RECORD_DELIVERY_ITEM_STATUS_LABELS,
  RECORD_DELIVERY_ITEM_STATUS_VARIANTS,
  RECORD_DELIVERY_STATUS_LABELS,
  RECORD_DELIVERY_STATUS_VARIANTS,
  RECORD_INWARD_STATUS_LABELS,
  RECORD_INWARD_STATUS_VARIANTS,
  DvdmsSyncType,
  RecordDeliveryItem,
  RecordDeliveryItemStatus,
  RecordDeliveryStatus,
  RecordInwardItem,
  DVDMS_ERROR_KEYS,
  DvdmsErrorCode,
  dvdmsErrorKey,
  isRecordDeliveryReceived,
} from "@/types/recordOrder";

import { SuperBatchRequestItem } from "@/types/superBatch";
import {
  SUPPLY_DELIVERY_ITEM_TYPE,
  SupplyDeliveryCondition,
  SupplyDeliveryStatus,
  SupplyDeliveryRetrieve,
} from "@/types/supplyDelivery";
import useRecordInwardDeliveries from "@/hooks/useRecordInwardDeliveries";

const deliveryItemSchema = (t: TFunction) =>
  z
    .looseObject({
      received_quantity: z.string(),
      expiry_date: z.string(),
      product_knowledge: z
        .looseObject({ slug: z.string().optional() })
        .optional(),
    })
    .superRefine((item, ctx) => {
      if (toQuantity(item.received_quantity) === 0) return;
      if (!item.product_knowledge?.slug) {
        ctx.addIssue({
          code: "custom",
          path: ["product_knowledge"],
          message: t("select_product_required"),
        });
      }
      if (!item.expiry_date) {
        ctx.addIssue({
          code: "custom",
          path: ["expiry_date"],
          message: t("expiry_date_required"),
        });
      }
    });

const deliveryItemsSchema = (t: TFunction) =>
  z.object({ items: z.array(deliveryItemSchema(t)) });

const MAX_ROWS_PER_SUPER_BATCH = Math.floor(MAX_REQUESTS_PER_SUPER_BATCH / 3);

/** An edited row sends at most 5 requests (see `buildEditRequests`). */
const MAX_EDIT_ROWS_PER_SUPER_BATCH = Math.floor(
  MAX_REQUESTS_PER_SUPER_BATCH / 5,
);

/** `product` and `supplyDelivery` are null when nothing was received. */
type EditRow = {
  savedItem: RecordDeliveryItem;
  product: Product | null;
  supplyDelivery: SupplyDeliveryRetrieve | null;
};

const savedExpiryOf = ({ savedItem, product }: EditRow) =>
  toDateInputValue(savedItem.inward_record_item.expiry_date) ||
  toLocalDateInputValue(product?.expiration_date);

/** CARE updates replace every field, so send the full product. */
const productUpdateBody = (
  product: Product,
  overrides: Record<string, unknown>,
) => ({
  status: product.status,
  batch: product.batch ?? {},
  expiration_date: product.expiration_date ?? null,
  standard_pack_size: product.standard_pack_size ?? null,
  purchase_price: product.purchase_price ?? null,
  extensions: product.extensions ?? {},
  ...overrides,
});

/** One at a time, like care_fe: creating supply deliveries locks the delivery order. */
const runSuperBatchesInOrder = async (batches: SuperBatchRequestItem[][]) => {
  const results: PromiseSettledResult<unknown>[] = [];
  for (const requests of batches) {
    try {
      results.push({
        status: "fulfilled",
        value: await performSuperBatchRequest({ requests }),
      });
    } catch (reason) {
      results.push({ status: "rejected", reason });
    }
  }
  return results;
};

const errorMessageOf = (error: unknown) =>
  error instanceof BatchError
    ? error.errorMessages[0]
    : (error as { message?: string })?.message;

const listAllRecordOrderItems = (instituteId: string, recordOrderId: string) =>
  listAllBatched({
    url: apis.item.path(instituteId, recordOrderId),
    params: { ordering: "-created_date" },
    fetchFirstPage: (params) =>
      apis.item.list(instituteId, recordOrderId, params),
    getKey: (item) => item.id,
  });

const isPendingReceipt = (item: RecordDeliveryItem) =>
  (item.status === RecordDeliveryItemStatus.draft ||
    item.status === RecordDeliveryItemStatus.reversed) &&
  (!item.supply_delivery ||
    item.supply_delivery.status === SupplyDeliveryStatus.in_progress);

type AddDeliveryItemsPageProps = {
  facilityId: string;
  locationId: string;
  requestOrderId: string;
  recordOrderId: string;
  deliveryOrderId: string;
};

const AddDeliveryItemsPage: FC<AddDeliveryItemsPageProps> = (props) => (
  <ShortcutProvider>
    <AddDeliveryItemsPageContent {...props} />
  </ShortcutProvider>
);

const AddDeliveryItemsPageContent: FC<AddDeliveryItemsPageProps> = ({
  facilityId,
  locationId,
  requestOrderId,
  recordOrderId,
  deliveryOrderId,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  useShortcutSubContext("facility:inventory");
  const queryClient = useQueryClient();
  const [isProcessing, setIsProcessing] = useState(false);
  const isProcessingRef = useRef(false);
  const [isSavingAll, setIsSavingAll] = useState(false);
  const isSavingAllRef = useRef(false);
  // True from Save click until the post-save refetch has landed and the saved rows are dropped from the
  // form, so the read-only table and the editable form never render together.
  const [isSettling, setIsSettling] = useState(false);
  // Whether the saved items were in the editable table when the save began: only then is the read-only
  // table hidden while settling (otherwise it was already on screen beside the form and must stay).
  const settlingFromEditRef = useRef(false);

  const { issue } = useSearch({ strict: false }) as { issue?: string | number };
  // The router JSON-parses search values, so `?issue=123` arrives as a number.
  const issueId = issue != null ? String(issue) : undefined;

  const { data: institute } = useQuery({
    queryKey: ["dvdms_institute", facilityId],
    queryFn: () => apis.institutes.get(facilityId),
  });

  const { data: recordOrdersData, isLoading: isRecordOrderLoading } = useQuery({
    queryKey: ["dvdms_record_order_status", institute?.id, requestOrderId],
    queryFn: () =>
      apis.recordOrders.list(institute!.id, {
        order: requestOrderId,
        limit: LIST_FETCH_LIMIT,
      }),
    enabled: !!institute?.id,
  });
  const recordOrder = recordOrdersData?.results?.find(
    (item) => item.id === recordOrderId,
  );

  const { data: outwardData, isLoading: isOutwardLoading } = useQuery({
    queryKey: ["dvdms_record_order_outward", institute?.id, recordOrder?.id],
    queryFn: () =>
      apis.recordOrderOutward.list(institute!.id, recordOrder!.id, {
        limit: 1,
      }),
    enabled: !!institute?.id && !!recordOrder?.id,
  });
  const outward = outwardData?.results?.[0];

  const {
    inwardRecord: fallbackInwardRecord,
    inwardRecords,
    deliveriesByInwardId,
    isLoading: isRecordInwardsLoading,
    isInwardFetching: isInwardListFetching,
    isFetchedAfterMount: isInwardListFresh,
  } = useRecordInwardDeliveries(institute?.id, outward?.id, {
    inwardRecordId: issueId,
  });

  const deliveryOwner = inwardRecords
    .map((record) => ({
      inwardRecord: record,
      recordDelivery: (deliveriesByInwardId.get(record.id) ?? []).find(
        (delivery) => delivery.delivery_order.id === deliveryOrderId,
      ),
    }))
    .find((entry) => !!entry.recordDelivery);

  const inwardRecord = deliveryOwner?.inwardRecord ?? fallbackInwardRecord;
  const recordDelivery = deliveryOwner?.recordDelivery;

  const {
    data: recordDeliveryDetail,
    isLoading: isLoadingSavedItems,
    isFetching: isDeliveryDetailFetching,
    isFetchedAfterMount: isDeliveryDetailFetchedAfterMount,
  } = useQuery({
    queryKey: [
      "dvdms_record_delivery_detail",
      institute?.id,
      inwardRecord?.id,
      recordDelivery?.id,
    ],
    queryFn: () =>
      apis.recordInwards.retrieveDelivery(
        institute!.id,
        inwardRecord!.id,
        recordDelivery!.id,
      ),
    enabled: !!institute?.id && !!inwardRecord?.id && !!recordDelivery?.id,
    refetchInterval: (query) =>
      query.state.data?.status === RecordDeliveryStatus.received
        ? ACKNOWLEDGEMENT_POLL_INTERVAL_MS
        : false,
  });

  const recordDeliveryStatus =
    recordDeliveryDetail?.status ?? recordDelivery?.status;

  // The reason a delivery was released is stored just before it leaves `received`, after polling has stopped.
  const previousStatusRef = useRef(recordDeliveryStatus);
  useEffect(() => {
    if (
      previousStatusRef.current === RecordDeliveryStatus.received &&
      recordDeliveryStatus !== RecordDeliveryStatus.received
    ) {
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_inward_detail"],
      });
    }
    previousStatusRef.current = recordDeliveryStatus;
  }, [recordDeliveryStatus, queryClient]);

  const savedItems = useMemo(
    () => recordDeliveryDetail?.items ?? [],
    [recordDeliveryDetail],
  );

  const savedInwardItemIds = useMemo(
    () => new Set(savedItems.map((item) => item.inward_record_item.id)),
    [savedItems],
  );

  const {
    data: recordInwardDetail,
    isLoading: isLoadingApiItems,
    isFetching: isInwardDetailFetching,
    isFetchedAfterMount: isInwardDetailFetchedAfterMount,
  } = useQuery({
    queryKey: ["dvdms_record_inward_detail", institute?.id, inwardRecord?.id],
    queryFn: () => apis.recordInwards.retrieve(institute!.id, inwardRecord!.id),
    enabled: !!institute?.id && !!inwardRecord?.id,
    // The acknowledgement error is stored on the inward record, so read it while acknowledging.
    refetchInterval: () =>
      recordDeliveryStatus === RecordDeliveryStatus.received
        ? ACKNOWLEDGEMENT_POLL_INTERVAL_MS
        : false,
  });

  const apiItems: RecordInwardItem[] = recordInwardDetail?.items ?? [];

  const drugIds = useMemo(
    () =>
      Array.from(new Set(apiItems.map((item) => item.drug_id).filter(Boolean))),
    [apiItems],
  );

  const { data: recordOrderItems, isLoading: isRecordOrderItemsLoading } =
    useQuery({
      queryKey: ["dvdms_record_order_items", institute?.id, recordOrderId],
      queryFn: () => listAllRecordOrderItems(institute!.id, recordOrderId),
      enabled: !!institute?.id,
    });

  const orderProductKnowledgeByDrugId = useMemo(() => {
    const byDrugId = new Map<string, ProductKnowledge>();
    for (const recordItem of recordOrderItems ?? []) {
      if (recordItem.drug?.id && recordItem.supply_request?.item) {
        byDrugId.set(recordItem.drug.id, recordItem.supply_request.item);
      }
    }
    return byDrugId;
  }, [recordOrderItems]);

  const unmappedDrugIds = useMemo(
    () =>
      drugIds.filter((drugId) => !orderProductKnowledgeByDrugId.has(drugId)),
    [drugIds, orderProductKnowledgeByDrugId],
  );

  const { data: mappingsByDrugId, isError: isMappingsError } = useQuery({
    queryKey: [
      "dvdms_product_mappings_by_drug",
      institute?.id,
      unmappedDrugIds,
    ],
    queryFn: async () => {
      const resultsPerChunk = await Promise.all(
        chunk(unmappedDrugIds, MAX_REQUESTS_PER_BATCH).map((drugIdChunk) =>
          performBatchRequest({
            requests: drugIdChunk.map((drugId) => ({
              reference_id: drugId,
              url: `${apis.productMappings.path(institute!.id)}?eaushadhi_drug_id=${encodeURIComponent(drugId)}&limit=1`,
              method: HttpMethod.GET,
            })),
          }).catch((error: unknown) =>
            error instanceof BatchError ? error.results : [],
          ),
        ),
      );

      const byDrugId = new Map<string, DvdmsProductMapping>();
      for (const result of resultsPerChunk.flat()) {
        if (result.status_code > 299) continue;
        const mapping = (
          result.data as PaginatedResponse<DvdmsProductMapping> | undefined
        )?.results?.[0];
        if (mapping) byDrugId.set(result.reference_id, mapping);
      }
      return byDrugId;
    },
    enabled:
      !!institute?.id &&
      !isRecordOrderItemsLoading &&
      unmappedDrugIds.length > 0,
  });

  /** The record order first, then whatever the mapping lookup filled in. */
  const productKnowledgeByDrugId = useMemo(() => {
    const byDrugId = new Map<string, ProductKnowledge>(
      orderProductKnowledgeByDrugId,
    );
    for (const [drugId, mapping] of mappingsByDrugId ?? []) {
      if (mapping?.product_knowledge && !byDrugId.has(drugId)) {
        byDrugId.set(drugId, mapping.product_knowledge);
      }
    }
    return byDrugId;
  }, [orderProductKnowledgeByDrugId, mappingsByDrugId]);

  const { unitById, isLoading: isUnitsLoading } = useDvdmsUnits(institute?.id);

  /**
   * The DVDMS unit of each drug — the record order's own drug details first,
   * then whatever the product mapping lookup filled in. Both carry the
   * `unit_id` that `lookup/units/` resolves.
   */
  const unitIdByDrugId = useMemo(() => {
    const byDrugId = new Map<string, string>();
    for (const recordItem of recordOrderItems ?? []) {
      if (recordItem.drug?.id && recordItem.drug.unit_id) {
        byDrugId.set(recordItem.drug.id, recordItem.drug.unit_id);
      }
    }
    for (const [drugId, mapping] of mappingsByDrugId ?? []) {
      const unitId = mapping?.eaushadhi_drug_details?.unit_id;
      if (unitId && !byDrugId.has(drugId)) byDrugId.set(drugId, unitId);
    }
    return byDrugId;
  }, [recordOrderItems, mappingsByDrugId]);

  const unitForDrugId = (drugId: string) => {
    const unitId = unitIdByDrugId.get(drugId);
    return unitId ? unitById.get(unitId) : undefined;
  };

  /**
   * The pack size CARE stores on the product and on the supply delivery.
   * `packSizeOf` falls back to 1 for a missing or unusable unit.
   */
  const packSizeForDrugId = (drugId: string) =>
    packSizeOf(unitForDrugId(drugId));

  const supplyRequestByRecordItemId = useMemo(() => {
    const byRecordItemId = new Map<string, string>();
    for (const recordItem of recordOrderItems ?? []) {
      if (recordItem.supply_request?.id) {
        byRecordItemId.set(recordItem.id, recordItem.supply_request.id);
      }
    }
    return byRecordItemId;
  }, [recordOrderItems]);

  /** What the order asked for, from each item's CARE supply request. */
  const requestedQuantityByRecordItemId = useMemo(() => {
    const byRecordItemId = new Map<string, number>();
    for (const recordItem of recordOrderItems ?? []) {
      if (recordItem.supply_request?.quantity != null) {
        byRecordItemId.set(
          recordItem.id,
          toQuantity(recordItem.supply_request.quantity),
        );
      }
    }
    return byRecordItemId;
  }, [recordOrderItems]);

  const inwardItemById = useMemo(
    () => new Map(apiItems.map((item) => [item.id, item])),
    [apiItems],
  );

  const requestedQuantityForInwardItem = (inwardItemId?: string) => {
    const recordItemId = inwardItemId
      ? inwardItemById.get(inwardItemId)?.record_order_item
      : undefined;
    return recordItemId
      ? requestedQuantityByRecordItemId.get(recordItemId)
      : undefined;
  };

  const itemsResolver = useMemo(
    () =>
      zodResolver(
        deliveryItemsSchema(t),
      ) as unknown as Resolver<DeliveryItemsFormValues>,
    [t],
  );

  const form = useForm<DeliveryItemsFormValues>({
    defaultValues: { items: [] },
    resolver: itemsResolver,
  });

  const { fields, replace } = useFieldArray({
    control: form.control,
    name: "items",
  });

  const isDrugLookupPending =
    unmappedDrugIds.length > 0 && !mappingsByDrugId && !isMappingsError;

  const isLoadingItems =
    isLoadingApiItems ||
    isRecordInwardsLoading ||
    isRecordOrderItemsLoading ||
    isDrugLookupPending ||
    isUnitsLoading ||
    isLoadingSavedItems;

  // Never show cached data: wait for one fetch after mount. Latched, so polling cannot bring the skeleton back.
  const isFreshNow =
    isInwardListFresh &&
    (!inwardRecord?.id || isInwardDetailFetchedAfterMount) &&
    (!recordDelivery?.id || isDeliveryDetailFetchedAfterMount);
  const isFreshRef = useRef(false);
  if (isFreshNow) isFreshRef.current = true;
  const isFresh = isFreshRef.current;
  const [hasSeeded, setHasSeeded] = useState(false);

  // Inward items just saved: kept out of the entry rows until the delivery detail confirms them, so a
  // refetch that lands in between cannot bring them back.
  const [justSavedIds, setJustSavedIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const markJustSaved = (ids: string[]) =>
    setJustSavedIds((prev) => new Set([...prev, ...ids]));
  // Ids saved but not yet dropped from the form; dropped by id once the refetch has landed.
  const pendingDropIdsRef = useRef<Set<string>>(new Set());
  const dropSavedRows = () => {
    const ids = pendingDropIdsRef.current;
    if (ids.size === 0) return;
    pendingDropIdsRef.current = new Set();
    // By id from the live values, never by stale index; failed rows keep their typed values.
    replace(
      form.getValues("items").filter((row) => !ids.has(row.inward_record_item)),
    );
  };
  useEffect(() => {
    if ([...justSavedIds].some((id) => savedInwardItemIds.has(id))) {
      setJustSavedIds(
        new Set([...justSavedIds].filter((id) => !savedInwardItemIds.has(id))),
      );
    }
  }, [justSavedIds, savedInwardItemIds]);

  const balanceItems = useMemo(
    () =>
      apiItems.filter(
        (item) =>
          !savedInwardItemIds.has(item.id) && !justSavedIds.has(item.id),
      ),
    [apiItems, savedInwardItemIds, justSavedIds],
  );

  // Entry rows follow the live item set: re-seed only when the ids change, so typed values survive refetches.
  const balanceKey = balanceItems
    .map((item) => item.id)
    .sort()
    .join(",");
  const seededKeyRef = useRef<string | null>(null);
  const [seedNonce, setSeedNonce] = useState(0);
  useEffect(() => {
    if (
      !isFresh ||
      isLoadingItems ||
      isInwardDetailFetching ||
      isDeliveryDetailFetching ||
      isProcessing ||
      isSavingAll
    ) {
      return;
    }
    setHasSeeded(true);
    // Compare with what the form really holds, not only the last seeded key, so stale rows always leave.
    const currentKey = form
      .getValues("items")
      .map((row) => row.inward_record_item)
      .sort()
      .join(",");
    if (currentKey === balanceKey) {
      seededKeyRef.current = balanceKey;
      return;
    }
    seededKeyRef.current = balanceKey;
    // Keep what the user already typed for items that are still pending.
    const typedRows = new Map(
      form.getValues("items").map((row) => [row.inward_record_item, row]),
    );
    replace(
      balanceItems.map(
        (item) =>
          typedRows.get(item.id) ?? {
            ...createEmptyDeliveryItem(),
            inward_record_item: item.id,
            drug_id: item.drug_id,
            drug_name: item.drug_name,
            eaushadhi_batch: item.batch,
            eaushadhi_expiry: toDateInputValue(item.expiry_date),
            expiry_date: toDateInputValue(item.expiry_date),
            received_quantity: String(toQuantity(item.received_quantity)),
            quantity_dispatched: String(toQuantity(item.received_quantity)),
            quantity_damaged: "0",
            quantity_short: "0",
            product_knowledge: productKnowledgeByDrugId.get(item.drug_id),
          },
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- balanceItems is covered by balanceKey; seedNonce forces a re-seed after the popup reset
  }, [
    isFresh,
    isLoadingItems,
    isInwardDetailFetching,
    isDeliveryDetailFetching,
    isProcessing,
    isSavingAll,
    balanceKey,
    savedInwardItemIds,
    seedNonce,
    productKnowledgeByDrugId,
    replace,
    form,
  ]);

  /**
   * Damaged plus missing — what the items form shows as the shortage. The API
   * keeps the missing count alone in `quantity_short`.
   */
  const shortageOf = (item: RecordDeliveryItem) =>
    toQuantity(item.quantity_damaged) + toQuantity(item.quantity_short);

  const savedItemGroups = useMemo(() => {
    const groups = new Map<string, RecordDeliveryItem[]>();
    for (const item of savedItems) {
      const key =
        inwardItemById.get(item.inward_record_item.id)?.record_order_item ??
        item.id;
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups.values()];
  }, [savedItems, inwardItemById]);

  const savedAcceptedByRecordItemId = useMemo(() => {
    const byRecordItemId = new Map<string, number>();
    for (const item of savedItems) {
      const recordItemId = inwardItemById.get(
        item.inward_record_item.id,
      )?.record_order_item;
      if (recordItemId) {
        byRecordItemId.set(
          recordItemId,
          (byRecordItemId.get(recordItemId) ?? 0) +
            toQuantity(item.quantity_accepted),
        );
      }
    }
    return byRecordItemId;
  }, [savedItems, inwardItemById]);

  /** What the order still needs: requested less what came in good condition. */
  const remainingToFulfillOf = (group: RecordDeliveryItem[]) => {
    const requested = requestedQuantityForInwardItem(
      group[0].inward_record_item.id,
    );
    const accepted = group.reduce(
      (total, item) => total + toQuantity(item.quantity_accepted),
      0,
    );
    return requested == null ? undefined : Math.max(0, requested - accepted);
  };

  const productBody = (item: DeliveryItemFormValues) => ({
    status: ProductStatus.active,
    batch: item.eaushadhi_batch ? { lot_number: item.eaushadhi_batch } : {},
    expiration_date: item.expiry_date,
    product_knowledge: item.product_knowledge!.slug,
    charge_item_definition: null,
    standard_pack_size: packSizeForDrugId(item.drug_id),
    purchase_price: 0,
    extensions: {},
  });

  const supplyDeliveryBody = (
    item: DeliveryItemFormValues,
    suppliedItem: string,
  ) => {
    const quantity = toQuantity(item.received_quantity);
    const packSize = packSizeForDrugId(item.drug_id);
    return {
      supplied_item_type: SUPPLY_DELIVERY_ITEM_TYPE,
      status: SupplyDeliveryStatus.in_progress,
      supplied_item_condition: SupplyDeliveryCondition.normal,
      // The good quantity is how many packs came in, the pack size is the
      // mapped DVDMS unit's conversion value, so the stocked quantity is the
      // two multiplied.
      supplied_item_quantity: quantity * packSize,
      supplied_item: suppliedItem,
      supplied_item_pack_quantity: quantity,
      supplied_item_pack_size: packSize,
      total_purchase_price: 0,
      supply_request: supplyRequestByRecordItemId.get(
        inwardItemById.get(item.inward_record_item)?.record_order_item ?? "",
      ),
      destination: locationId,
      order: deliveryOrderId,
      extensions: {},
    };
  };

  const buildRowRequests = (
    item: DeliveryItemFormValues,
    index: number,
    recordDeliveryId: string,
  ): SuperBatchRequestItem[] => {
    const isReceived = toQuantity(item.received_quantity) > 0;
    const productRef = `product-${index}`;
    const supplyDeliveryRef = `supply-delivery-${index}`;

    // CARE supply deliveries need a quantity of at least 1, so a row with
    // nothing received is recorded on DVDMS only.
    const requests: SuperBatchRequestItem[] = isReceived
      ? [
          {
            reference_id: productRef,
            url: apis.products.path(facilityId),
            method: HttpMethod.POST,
            body: productBody(item),
          },
          {
            reference_id: supplyDeliveryRef,
            url: apis.supplyDeliveries.path,
            method: HttpMethod.POST,
            body: supplyDeliveryBody(item, ""),
            replacements: [
              {
                source_path: { reference_id: productRef, path: "id" },
                value_path: {
                  reference_id: supplyDeliveryRef,
                  path: "supplied_item",
                },
              },
            ],
          },
        ]
      : [];

    // Rows added by hand have no eAushadhi item to record against.
    if (!item.inward_record_item) return requests;

    const deliveryItemRef = `delivery-item-${index}`;
    requests.push({
      reference_id: deliveryItemRef,
      url: apis.recordInwards.deliveryItemsPath(
        institute!.id,
        inwardRecord!.id,
        recordDeliveryId,
      ),
      method: HttpMethod.POST,
      body: {
        inward_record_item: item.inward_record_item,
        ...(isReceived && { supply_delivery: "" }),
        quantity_dispatched: toQuantity(item.quantity_dispatched),
        quantity_accepted: toQuantity(item.received_quantity),
        quantity_damaged: toQuantity(item.quantity_damaged),
        quantity_short: toQuantity(item.quantity_short),
      },
      replacements: isReceived
        ? [
            {
              source_path: { reference_id: supplyDeliveryRef, path: "id" },
              value_path: {
                reference_id: deliveryItemRef,
                path: "supply_delivery",
              },
            },
          ]
        : undefined,
    });

    return requests;
  };

  // Set while "Save" runs several steps, so the queries are refreshed once at the end.
  const deferInvalidateRef = useRef(false);
  const editAppliedRef = useRef(false);
  const invalidateDeliveryQueries = () => {
    // Nothing on this page waits on the inwards list, so it is not awaited.
    void queryClient.invalidateQueries({ queryKey: ["dvdms_record_inwards"] });
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ["dvdms_record_deliveries"] }),
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_delivery_detail"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_inward_detail"],
      }),
      queryClient.invalidateQueries({ queryKey: ["dvdms_products"] }),
    ]);
  };

  const onInvalidItems =
    (formApi: UseFormReturn<DeliveryItemsFormValues>) =>
    (errors: FieldErrors<DeliveryItemsFormValues>) => {
      const rowIndex = errors.items?.findIndex?.((row) => row) ?? -1;
      const displayedRow =
        groupFormRows(formApi.getValues("items"))
          .flatMap((group) => group.members)
          .findIndex(({ index }) => index === rowIndex) + 1;
      toast.error(
        t("row_error", {
          row: displayedRow,
          message: (
            Object.values(errors.items?.[rowIndex] ?? {}) as FieldError[]
          ).find((error) => error?.message)?.message,
        }),
      );
    };

  const editChangedRef = useRef(false);
  const savedToastShownRef = useRef(false);

  const onSubmit = form.handleSubmit(async (data) => {
    if (!institute?.id || !inwardRecord?.id) {
      toast.error(t("failed_to_save_delivery_items"));
      return;
    }
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;

    setIsProcessing(true);
    settlingFromEditRef.current = showEditTable;
    setIsSettling(true);
    try {
      const recordDeliveryId =
        recordDelivery?.id ??
        (
          await apis.recordInwards.createDelivery(
            institute.id,
            inwardRecord.id,
            {
              delivery_order: deliveryOrderId,
              record_order: recordOrderId,
              status: RecordDeliveryStatus.pending,
            },
          )
        ).id;

      const rows = data.items.map((item, index) => ({
        index,
        requests: buildRowRequests(item, index, recordDeliveryId),
      }));
      let failedCount = 0;

      // A batch is one transaction, so chunk by row to keep each product and
      // supply delivery together with the item that references them.
      const rowChunks = chunk(rows, MAX_ROWS_PER_SUPER_BATCH);
      const chunkResults = await runSuperBatchesInOrder(
        rowChunks.map((rowChunk) => rowChunk.flatMap((row) => row.requests)),
      );

      const savedIndices: number[] = [];
      const failureMessages: string[] = [];
      chunkResults.forEach((result, chunkIndex) => {
        const rowChunk = rowChunks[chunkIndex];
        if (result.status === "fulfilled") {
          savedIndices.push(...rowChunk.map((row) => row.index));
          return;
        }
        failedCount += rowChunk.length;
        if (result.reason instanceof BatchError) {
          failureMessages.push(...result.reason.errorMessages);
        }
      });

      if (savedIndices.length > 0) {
        const savedIds = savedIndices.map(
          (i) => data.items[i].inward_record_item,
        );
        markJustSaved(savedIds);
        savedIds.forEach((id) => pendingDropIdsRef.current.add(id));
        savedToastShownRef.current = true;
        toast.success(
          t("delivery_items_saved", {
            count: new Set([...savedInwardItemIds, ...savedIds]).size,
          }),
        );

        if (deferInvalidateRef.current) {
          // onSaveAll refreshes once, then retires the edit rows.
          editAppliedRef.current = true;
        } else {
          await invalidateDeliveryQueries();
          // Refetch landed: the saved list is in, so dropping the rows now shows the read-only table
          // (no blank frame) without waiting on the seeding effect's fetching flags.
          dropSavedRows();
          clearEditState();
        }
      }
      if (failedCount > 0) {
        toast.error(
          failureMessages[0] ||
            t("delivery_items_save_failed", { count: failedCount }),
        );
      }
    } catch (error) {
      toast.error(
        (error as { message?: string })?.message ||
          t("failed_to_save_delivery_items"),
      );
    } finally {
      isProcessingRef.current = false;
      setIsProcessing(false);
      // onSaveAll owns the flag when it defers; it resets after its own refetch and drop.
      if (!deferInvalidateRef.current) setIsSettling(false);
    }
  }, onInvalidItems(form));

  const pendingSavedItems = useMemo(
    () => savedItems.filter(isPendingReceipt),
    [savedItems],
  );

  const editForm = useForm<DeliveryItemsFormValues>({
    defaultValues: { items: [] },
    resolver: itemsResolver,
  });
  const { fields: editFields } = useFieldArray({
    control: editForm.control,
    name: "items",
  });
  // Rows are tagged with the saved-items key they were loaded for; a different key means they are stale.
  const savedItemsKey = savedItems.map((item) => item.id).join(",");
  const [editState, setEditState] = useState<{
    key: string;
    rows: EditRow[];
  } | null>(null);
  const editLoadedKeyRef = useRef<string | null>(null);
  const autoEditRef = useRef(false);
  const contentShownRef = useRef(false);
  const clearEditState = () => {
    editLoadedKeyRef.current = null;
    setEditState(null);
  };
  // Held while settling: the refetch changes the key, which must not flip the layout before the drop.
  const isEditStale =
    !isSettling && !!editState && editState.key !== savedItemsKey;
  const editRows = isEditStale ? null : (editState?.rows ?? null);
  const isEditingSaved = editRows !== null;

  const startEditMutation = useMutation({
    mutationFn: async (_key: string): Promise<EditRow[]> => {
      const receivedItems = pendingSavedItems.filter(
        (item) => item.supply_delivery,
      );
      if (receivedItems.some((item) => !item.product?.id)) {
        throw new Error(t("delivery_items_edit_load_failed"));
      }
      const results = await Promise.all(
        chunk(receivedItems, MAX_REQUESTS_PER_BATCH / 2).map((items) =>
          performBatchRequest({
            requests: items.flatMap((item) => [
              {
                reference_id: `product-${item.id}`,
                url: apis.products.detailPath(facilityId, item.product!.id),
                method: HttpMethod.GET,
              },
              {
                reference_id: `supply-delivery-${item.id}`,
                url: apis.supplyDeliveries.detailPath(item.supply_delivery!.id),
                method: HttpMethod.GET,
              },
            ]),
          }),
        ),
      );
      const dataByReference = new Map(
        results.flat().map((result) => [result.reference_id, result.data]),
      );
      return pendingSavedItems.map((savedItem) => ({
        savedItem,
        product:
          (dataByReference.get(`product-${savedItem.id}`) as Product) ?? null,
        supplyDelivery:
          (dataByReference.get(
            `supply-delivery-${savedItem.id}`,
          ) as SupplyDeliveryRetrieve) ?? null,
      }));
    },
    onSuccess: (rows, key) => {
      editForm.reset({
        items: rows.map((row) => {
          const drugId =
            inwardItemById.get(row.savedItem.inward_record_item.id)?.drug_id ??
            "";
          return {
            ...createEmptyDeliveryItem(),
            inward_record_item: row.savedItem.inward_record_item.id,
            drug_id: drugId,
            drug_name: row.savedItem.inward_record_item.item_name,
            eaushadhi_batch: row.savedItem.inward_record_item.batch_number,
            eaushadhi_expiry: toDateInputValue(
              row.savedItem.inward_record_item.expiry_date,
            ),
            expiry_date: savedExpiryOf(row),
            quantity_dispatched: String(
              toQuantity(row.savedItem.quantity_dispatched),
            ),
            quantity_damaged: String(
              toQuantity(row.savedItem.quantity_damaged),
            ),
            received_quantity: String(
              toQuantity(row.savedItem.quantity_accepted),
            ),
            quantity_short: String(toQuantity(row.savedItem.quantity_short)),
            product_knowledge:
              row.product?.product_knowledge ??
              productKnowledgeByDrugId.get(drugId),
            is_manually_edited: true,
          };
        }),
      });
      setEditState({ key, rows });
    },
    onSettled: () => {
      autoEditRef.current = false;
    },
    onError: (error: unknown) => {
      toast.error(
        errorMessageOf(error) || t("delivery_items_edit_load_failed"),
      );
    },
  });

  const buildEditRequests = (
    row: EditRow,
    item: DeliveryItemFormValues,
    index: number,
  ): SuperBatchRequestItem[] => {
    const { savedItem, product, supplyDelivery } = row;
    const received = toQuantity(item.received_quantity);
    const counts = {
      quantity_accepted: received,
      quantity_damaged: toQuantity(item.quantity_damaged),
      quantity_short: toQuantity(item.quantity_short),
    };
    const areCountsChanged =
      received !== toQuantity(savedItem.quantity_accepted) ||
      counts.quantity_damaged !== toQuantity(savedItem.quantity_damaged) ||
      counts.quantity_short !== toQuantity(savedItem.quantity_short);

    // A row only has a CARE product and supply delivery while something is received.
    const wasReceived = !!product && !!supplyDelivery;
    const isReceived = received > 0;
    const isKept = wasReceived && isReceived;
    const isProductKnowledgeChanged =
      isKept &&
      item.product_knowledge?.slug !== product?.product_knowledge.slug;
    const isReceivedChanged =
      isKept && received !== toQuantity(savedItem.quantity_accepted);
    const isExpiryChanged = isKept && item.expiry_date !== savedExpiryOf(row);
    /**
     * A row saved before the DVDMS unit was taken into account — or one whose
     * mapping now resolves to a different unit — carries a pack size, and so a
     * stocked quantity, that no longer matches. Re-saving the row corrects
     * both, rather than leaving it to a backfill.
     */
    const isPackSizeChanged =
      isKept &&
      packSizeForDrugId(item.drug_id) !==
        Number(product?.standard_pack_size ?? 1);

    const needsNewProduct =
      isReceived && (!wasReceived || isProductKnowledgeChanged);
    const needsNewSupplyDelivery =
      needsNewProduct || isReceivedChanged || isPackSizeChanged;

    const requests: SuperBatchRequestItem[] = [];
    const newProductRef = `edit-product-${index}`;
    const newSupplyDeliveryRef = `edit-supply-delivery-${index}`;

    if (needsNewProduct) {
      requests.push({
        reference_id: newProductRef,
        url: apis.products.path(facilityId),
        method: HttpMethod.POST,
        body: productBody(item),
      });
    }

    if (product && (!isReceived || isProductKnowledgeChanged)) {
      requests.push({
        reference_id: `retire-product-${index}`,
        url: apis.products.detailPath(facilityId, product.id),
        method: HttpMethod.PUT,
        body: productUpdateBody(product, {
          status: ProductStatus.entered_in_error,
        }),
      });
    } else if (
      product &&
      (isReceivedChanged || isExpiryChanged || isPackSizeChanged)
    ) {
      requests.push({
        reference_id: `update-product-${index}`,
        url: apis.products.detailPath(facilityId, product.id),
        method: HttpMethod.PUT,
        body: productUpdateBody(product, {
          standard_pack_size: packSizeForDrugId(item.drug_id),
          ...(isExpiryChanged && { expiration_date: item.expiry_date }),
        }),
      });
    }

    if (supplyDelivery && (!isReceived || needsNewSupplyDelivery)) {
      requests.push({
        reference_id: `abandon-supply-delivery-${index}`,
        url: apis.supplyDeliveries.detailPath(supplyDelivery.id),
        method: HttpMethod.PUT,
        body: {
          status: SupplyDeliveryStatus.abandoned,
          supplied_item_condition: supplyDelivery.supplied_item_condition,
          total_purchase_price: supplyDelivery.total_purchase_price,
          extensions: supplyDelivery.extensions ?? {},
        },
      });
    }

    if (needsNewSupplyDelivery) {
      requests.push({
        reference_id: newSupplyDeliveryRef,
        url: apis.supplyDeliveries.path,
        method: HttpMethod.POST,
        body: supplyDeliveryBody(item, needsNewProduct ? "" : product!.id),
        replacements: needsNewProduct
          ? [
              {
                source_path: { reference_id: newProductRef, path: "id" },
                value_path: {
                  reference_id: newSupplyDeliveryRef,
                  path: "supplied_item",
                },
              },
            ]
          : undefined,
      });
    }

    const deliveryItemPath = apis.recordInwards.deliveryItemPath(
      institute!.id,
      inwardRecord!.id,
      recordDelivery!.id,
      savedItem.id,
    );
    const deliveryItemRef = `edit-delivery-item-${index}`;
    if (needsNewSupplyDelivery) {
      requests.push({
        reference_id: deliveryItemRef,
        url: deliveryItemPath,
        method: HttpMethod.PATCH,
        body: { supply_delivery: "", ...counts },
        replacements: [
          {
            source_path: { reference_id: newSupplyDeliveryRef, path: "id" },
            value_path: {
              reference_id: deliveryItemRef,
              path: "supply_delivery",
            },
          },
        ],
      });
    } else if (areCountsChanged) {
      // With nothing received, the backend unlinks the abandoned supply delivery.
      requests.push({
        reference_id: deliveryItemRef,
        url: deliveryItemPath,
        method: HttpMethod.PATCH,
        body: counts,
      });
    }

    return requests;
  };

  const saveEditMutation = useMutation({
    mutationFn: async (items: DeliveryItemFormValues[]) => {
      const rows = (editRows ?? [])
        .map((row, index) => buildEditRequests(row, items[index], index))
        .filter((requests) => requests.length > 0);
      if (rows.length === 0) {
        clearEditState();
        return 0;
      }

      const results = await runSuperBatchesInOrder(
        chunk(rows, MAX_EDIT_ROWS_PER_SUPER_BATCH).map((rowChunk) =>
          rowChunk.flat(),
        ),
      );
      // Refetch before leaving edit mode, so nothing acts on retired supply deliveries.
      if (results.some((result) => result.status === "fulfilled")) {
        if (deferInvalidateRef.current) {
          editAppliedRef.current = true;
        } else {
          await invalidateDeliveryQueries();
          clearEditState();
        }
      }
      const failed = results.find(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected",
      );
      if (failed) throw failed.reason;
      return rows.length;
    },
    onSuccess: (count) => {
      if (count === 0) return;
      // onSaveAll toasts once at the end; edits only touch saved rows, so the total is every saved item.
      if (deferInvalidateRef.current) editChangedRef.current = true;
      else
        toast.success(
          t("delivery_items_saved", { count: savedInwardItemIds.size }),
        );
    },
    onError: (error: unknown) => {
      toast.error(errorMessageOf(error) || t("delivery_items_update_failed"));
    },
  });

  /** Resolves true once the edited rows are saved; false when invalid or the save failed (already toasted). */
  const saveEditedRows = async () => {
    let isSaved = false;
    await editForm.handleSubmit(async (data) => {
      await saveEditMutation.mutateAsync(data.items).then(
        () => {
          isSaved = true;
        },
        () => undefined,
      );
    }, onInvalidItems(editForm))();
    return isSaved;
  };

  /**
   * CARE counts stock in only from supply deliveries that are `completed`, and
   * the ones raised while saving rows are `in_progress`, so nothing reaches
   * inventory until they are completed here.
   *
   * Deliveries in any other status are skipped: core rejects a status change
   * on one already completed, abandoned or entered in error, and a batch is one
   * transaction, so a single rejection would roll the rest back on a retry.
   */
  const completeSupplyDeliveries = async () => {
    const requests = savedItems
      .filter(
        (item) =>
          item.supply_delivery?.status === SupplyDeliveryStatus.in_progress,
      )
      .map((item) => ({
        reference_id: `complete-supply-delivery-${item.id}`,
        url: apis.supplyDeliveries.detailPath(item.supply_delivery!.id),
        method: HttpMethod.PUT,
        // A record delivery item does not carry the price or extensions, so
        // the values every delivery raised here is created with are restated
        // rather than read back: the update replaces what it is not sent.
        body: {
          status: SupplyDeliveryStatus.completed,
          supplied_item_condition:
            item.supply_delivery!.supplied_item_condition,
          total_purchase_price: 0,
          extensions: {},
        },
      }));

    // One at a time: an update locks the delivery order, as creation does.
    for (const batch of chunk(requests, MAX_REQUESTS_PER_BATCH)) {
      await performBatchRequest({ requests: batch });
    }
  };

  /**
   * The order the deliveries hang off stays open until it is completed, and
   * core refuses to complete one while any of its supply deliveries is still in
   * progress ("Finalise Deliveries before completing order"), so this runs
   * after them.
   *
   * It is read first for two reasons: core lets a completed order be cancelled
   * but not completed again, so a retry would be rejected, and the update
   * replaces the note and extensions it is not sent.
   */
  const completeDeliveryOrder = async () => {
    const deliveryOrder = await apis.deliveryOrders.retrieve(
      facilityId,
      deliveryOrderId,
    );
    if (FINALISED_DELIVERY_ORDER_STATUSES.includes(deliveryOrder.status))
      return;

    await apis.deliveryOrders.update(facilityId, deliveryOrderId, {
      status: DeliveryOrderStatus.completed,
      name: deliveryOrder.name,
      note: deliveryOrder.note,
      extensions: deliveryOrder.extensions ?? {},
    });
  };

  const completeRecordDeliveryMutation = useMutation({
    mutationFn: async () => {
      if (!institute?.id || !inwardRecord?.id || !recordDelivery?.id) {
        throw new Error("Missing institute, inward record or record delivery");
      }
      // Stock first: acknowledging is an external write to DVDMS and cannot be
      // taken back, so it is left until CARE's own books are settled. A failure
      // here sends nothing to DVDMS, and the button retries the whole step.
      await completeSupplyDeliveries();
      await completeDeliveryOrder();
      return apis.recordInwards.updateDelivery(
        institute.id,
        inwardRecord.id,
        recordDelivery.id,
        { status: RecordDeliveryStatus.received },
      );
    },
    onSuccess: () => {
      toast.success(t("record_delivery_completion_started"));
    },
    onError: (error: unknown) => {
      const code = (error as { data?: { code?: string } })?.data?.code;
      if (code && DVDMS_ERROR_KEYS[code]) {
        toast.error(
          t(dvdmsErrorKey({ code, sync_type: DvdmsSyncType.fetch_issue })),
        );
        return;
      }
      toast.error(
        errorMessageOf(error) || t("record_delivery_complete_failed"),
      );
    },
    onSettled: invalidateDeliveryQueries,
  });

  /**
   * Acknowledging an issue happens on the backend after the delivery is
   * received, so a failure only shows up on a later poll — as a DVDMS error on
   * the issue it belongs to. Toast it once per failure,
   * keyed on the sync log, so polling does not keep repeating it.
   */
  const acknowledgementError = recordInwardDetail
    ? recordInwardDetail.meta?.error
    : inwardRecord?.meta?.error;
  const isCareFailure =
    acknowledgementError?.code === DvdmsErrorCode.careCompletionFailed;
  const ackErrorKey = isCareFailure
    ? (acknowledgementError?.failed_at ?? "")
    : acknowledgementError?.sync_type === DvdmsSyncType.acknowledge_issue
      ? (acknowledgementError.sync_log_id ??
        acknowledgementError.failed_at ??
        acknowledgementError.code ??
        "")
      : "";
  const notifiedAcknowledgementErrorRef = useRef<string | null>(null);

  useEffect(() => {
    if (!acknowledgementError || !ackErrorKey) return;
    if (notifiedAcknowledgementErrorRef.current === ackErrorKey) return;
    notifiedAcknowledgementErrorRef.current = ackErrorKey;
    toast.error(t(dvdmsErrorKey(acknowledgementError)));
  }, [acknowledgementError, ackErrorKey, t]);

  const isAcknowledging =
    recordDeliveryStatus === RecordDeliveryStatus.received && !isCareFailure;

  // Saved rows first, then rows not yet saved, from the one Save button.
  const onSaveAll = async () => {
    if (isSavingAllRef.current) return;
    isSavingAllRef.current = true;
    // Not gated on formState.isDirty: it is a render-subscribed proxy, so it reads false here. Unchanged rows are skipped by the mutation.
    deferInvalidateRef.current = true;
    editChangedRef.current = false;
    savedToastShownRef.current = false;
    setIsSavingAll(true);
    settlingFromEditRef.current = showEditTable;
    setIsSettling(true);
    try {
      if (isEditingSaved && !(await saveEditedRows())) return;
      if (fields.length > 0) await onSubmit();
      // New rows toast their own total; otherwise (none, or all failed) report the edit.
      if (editChangedRef.current && !savedToastShownRef.current)
        toast.success(
          t("delivery_items_saved", { count: savedInwardItemIds.size }),
        );
    } finally {
      deferInvalidateRef.current = false;
      // One refresh for every step; the edit rows are retired only after it.
      await invalidateDeliveryQueries();
      dropSavedRows();
      if (editAppliedRef.current) clearEditState();
      editAppliedRef.current = false;
      isSavingAllRef.current = false;
      setIsSavingAll(false);
      setIsSettling(false);
    }
  };

  const canCompleteRecordDelivery =
    !!recordDelivery?.id &&
    (!isRecordDeliveryReceived(recordDeliveryStatus) ||
      (recordDeliveryStatus === RecordDeliveryStatus.received &&
        isCareFailure)) &&
    recordDeliveryStatus !== RecordDeliveryStatus.cancelled &&
    fields.length === 0 &&
    savedItems.length > 0 &&
    !isProcessing &&
    !isSavingAll;

  const canEditSavedRows =
    !!recordDelivery?.id &&
    savedItems.length > 0 &&
    recordDeliveryStatus !== RecordDeliveryStatus.received &&
    !isRecordDeliveryReceived(recordDeliveryStatus) &&
    recordDeliveryStatus !== RecordDeliveryStatus.cancelled &&
    pendingSavedItems.length === savedItems.length;

  const canEditSavedItems =
    canCompleteRecordDelivery &&
    canEditSavedRows &&
    !isProcessing &&
    !isSavingAll;

  // Saved items are read-only after a save. With rows still to enter (e.g. DVDMS changed items), they open
  // in the same editable table; they return to read-only once saved. Reload when the saved items change.
  // Layout comes from data, not from the async edit load: one merged table whenever there are rows to enter.
  // Only genuinely unsaved rows count: right after a save, `fields` still holds the saved row for one render
  // (the seeding effect drops it after isSavingAll clears). Counting it would auto-start an edit load that
  // flips the page back to the editable form once it resolves.
  const hasEntryRows = fields.some(
    (row) =>
      !savedInwardItemIds.has(row.inward_record_item) &&
      !justSavedIds.has(row.inward_record_item),
  );
  const showMerged = canEditSavedRows && hasEntryRows;
  const showEditTable = showMerged || isEditingSaved;
  // While every saved item is still a row of the entry form (save done, seeding not yet), show only the form.
  const isSavedShownInForm =
    !showEditTable &&
    fields.length > 0 &&
    savedItems.every((item) =>
      fields.some(
        (row) => row.inward_record_item === item.inward_record_item.id,
      ),
    );
  const needsEditLoad =
    showMerged &&
    !isProcessing &&
    !isSavingAll &&
    (editState === null || editState.key !== savedItemsKey);
  useEffect(() => {
    if (!needsEditLoad || editLoadedKeyRef.current === savedItemsKey) return;
    editLoadedKeyRef.current = savedItemsKey;
    autoEditRef.current = true;
    startEditMutation.mutate(savedItemsKey);
    // mutate is stable; one attempt per key, so a failed load cannot loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsEditLoad, savedItemsKey]);
  // The automatic edit load is part of the first layout: hold the skeleton (and the popup) until it settles.
  const isAutoEditLoading =
    (needsEditLoad && editLoadedKeyRef.current !== savedItemsKey) ||
    (startEditMutation.isPending && autoEditRef.current);

  const issueChanged = useIssueChangedStage(
    acknowledgementError,
    isFresh &&
      hasSeeded &&
      !isInwardDetailFetching &&
      !isInwardListFetching &&
      !isDeliveryDetailFetching &&
      !isAutoEditLoading,
  );
  // Re-seed from fresh data (the seeding effect waits for the queries to stop fetching).
  useEffect(() => {
    if (!issueChanged.stage) return;
    form.reset({ items: [] });
    seededKeyRef.current = null;
    setSeedNonce((n) => n + 1);
  }, [issueChanged.stage, form]);

  const groupFormRows = <T extends { inward_record_item: string }>(
    rows: T[],
  ) => {
    const groups = new Map<
      string,
      { recordItemId?: string; members: { field: T; index: number }[] }
    >();
    rows.forEach((field, index) => {
      const recordItemId = inwardItemById.get(
        field.inward_record_item,
      )?.record_order_item;
      const key = recordItemId ?? `row-${index}`;
      const group = groups.get(key) ?? { recordItemId, members: [] };
      group.members.push({ field, index });
      groups.set(key, group);
    });
    return [...groups.values()];
  };

  /** One table for every row; each section is a separate form (saved rows being edited, rows not yet saved). */
  const renderItemsForm = (
    sections: {
      tableForm: UseFormReturn<DeliveryItemsFormValues>;
      rows: FieldArrayWithId<DeliveryItemsFormValues, "items", "id">[];
      countSavedAccepted: boolean;
    }[],
    onFormSubmit: () => void,
    isSaving: boolean,
  ) => (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onFormSubmit();
        }}
        className="space-y-6"
      >
        <Table columnBorders>
          <TableHeader>
            <TableRow>
              <TableHead colSpan={3} className="text-center border-b">
                {t("eaushadhi")}
              </TableHead>
              <TableHead rowSpan={2} className="min-w-[280px]">
                {t("product_knowledge")}
              </TableHead>
              <TableHead rowSpan={2} className="min-w-[100px]">
                {t("requested_qty")}
              </TableHead>
              <TableHead rowSpan={2} className="min-w-[88px] whitespace-normal">
                {t("dvdms_dispatched_qty")}
              </TableHead>
              <TableHead colSpan={3} className="text-center border-b">
                {t("received_qty")}
              </TableHead>
              <TableHead rowSpan={2} className="min-w-[100px]">
                {t("receipt_shortage")}
              </TableHead>
              <TableHead rowSpan={2} className="min-w-[92px] whitespace-normal">
                {t("remaining_qty_to_fulfill")}
              </TableHead>
            </TableRow>
            <TableRow>
              <TableHead className="min-w-[180px]">{t("drug")}</TableHead>
              <TableHead className="min-w-[120px]">{t("batch")}</TableHead>
              <TableHead className="min-w-[112px] border-r">
                {t("expiry")}
              </TableHead>
              <TableHead className="min-w-[100px]">{t("total")}</TableHead>
              <TableHead className="min-w-[100px]">{t("good")}</TableHead>
              <TableHead className="min-w-[100px] border-r">
                {t("damaged")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-sm">
            {sections.map(({ tableForm, rows, countSavedAccepted }) => (
              <Form key={tableForm === form ? "new" : "saved"} {...tableForm}>
                {groupFormRows(rows).flatMap(({ recordItemId, members }) =>
                  members.map(({ field, index }) => (
                    <DeliveryItemRow
                      key={field.id}
                      form={tableForm}
                      index={index}
                      facilityId={facilityId}
                      unit={unitForDrugId(field.drug_id)}
                      requestedQuantity={requestedQuantityForInwardItem(
                        field.inward_record_item,
                      )}
                      groupIndices={members.map((member) => member.index)}
                      acceptedOutsideForm={
                        countSavedAccepted && recordItemId
                          ? savedAcceptedByRecordItemId.get(recordItemId)
                          : undefined
                      }
                    />
                  )),
                )}
              </Form>
            ))}
          </TableBody>
        </Table>
        <div className="flex justify-end gap-3">
          <Button type="submit" disabled={isSaving}>
            {isSaving && <Loader2Icon className="size-4 animate-spin" />}
            {t("save")}
            <ShortcutBadge actionId="submit-action" />
          </Button>
        </div>
      </form>
    </>
  );

  const isLoadingContext =
    isRecordOrderLoading || isOutwardLoading || isRecordInwardsLoading;

  // Held only until the first content frame, so a later partial-failure reload cannot bring it back.
  const isSkeleton =
    isLoadingContext ||
    isLoadingItems ||
    !isFresh ||
    !hasSeeded ||
    (isAutoEditLoading && !contentShownRef.current);
  if (!isSkeleton) contentShownRef.current = true;

  return (
    <div className="py-4 min-w-0">
      <div className="space-y-6">
        <div className="flex flex-wrap lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <BackButton
              size="icon"
              variant="outline"
              className="shrink-0"
              fallback={dvdmsRecordPath(
                facilityId,
                locationId,
                requestOrderId,
                recordOrderId,
              )}
            >
              <ChevronLeftIcon className="size-4" />
              <span className="sr-only">{t("back")}</span>
            </BackButton>
            <div className="min-w-0">
              <h4>{t("add_delivery_items")}</h4>
              <p className="text-sm text-gray-700">
                {t("add_delivery_items_description")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {!isSkeleton && canEditSavedItems && !isEditingSaved && (
              <Button
                type="button"
                variant="outline"
                onClick={() => startEditMutation.mutate(savedItemsKey)}
                disabled={
                  startEditMutation.isPending ||
                  completeRecordDeliveryMutation.isPending
                }
              >
                {startEditMutation.isPending ? (
                  <Loader2Icon className="size-4 animate-spin" />
                ) : (
                  <Edit className="size-4" />
                )}
                {t("edit")}
                <ShortcutBadge actionId="edit-order" />
              </Button>
            )}
          </div>
        </div>

        {isSkeleton ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <>
            <Card>
              <CardContent className="space-y-1 p-4">
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                  <div>
                    <label className="text-sm font-medium text-gray-700">
                      {t("deliver_to")}
                    </label>
                    <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                      {recordOrder?.institute_store?.store.name ?? "—"}
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700">
                      {t("supplier")}
                    </label>
                    <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                      {recordOrder?.institute_supplier?.supplier?.name ?? "—"}
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700">
                      {t("status")}
                    </label>
                    <div>
                      {!recordDeliveryStatus ? (
                        <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                          —
                        </div>
                      ) : (
                        <Badge
                          className="rounded-sm"
                          variant={
                            RECORD_DELIVERY_STATUS_VARIANTS[
                              recordDeliveryStatus
                            ] ?? "secondary"
                          }
                        >
                          {t(
                            RECORD_DELIVERY_STATUS_LABELS[
                              recordDeliveryStatus
                            ] ?? recordDeliveryStatus,
                          )}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700">
                      {t("eaushadhi_indent_status")}
                    </label>
                    <div>
                      <DvdmsIssueStatusBadge
                        status={outward?.eaushadhi_indent_status}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700">
                      {t("care_indent_no")}
                    </label>
                    <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                      {recordOrder?.care_indent_no ?? "—"}
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700">
                      {t("eaushadhi_indent_no")}
                    </label>
                    <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                      {outward?.eaushadhi_indent_no ?? "—"}
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700">
                      {t("issue_no")}
                    </label>
                    <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                      {inwardRecord?.eaushadhi_issue_no ?? "—"}
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-gray-700">
                      {t("dvdms_status")}
                    </label>
                    <div>
                      {inwardRecord?.eaushadhi_issue_status ? (
                        <Badge
                          className="rounded-sm"
                          variant={
                            RECORD_INWARD_STATUS_VARIANTS[
                              inwardRecord.eaushadhi_issue_status
                            ] ?? "secondary"
                          }
                        >
                          {t(
                            RECORD_INWARD_STATUS_LABELS[
                              inwardRecord.eaushadhi_issue_status
                            ] ?? inwardRecord.eaushadhi_issue_status,
                          )}
                        </Badge>
                      ) : (
                        <div className="text-lg font-semibold text-gray-950 wrap-break-word">
                          —
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {savedItems.length > 0 &&
              !isSavedShownInForm &&
              !(
                isSettling &&
                settlingFromEditRef.current &&
                fields.length > 0 &&
                !showEditTable
              ) && (
                <div className="space-y-3">
                  <div className={showEditTable ? "hidden" : undefined}>
                    <h3 className="text-base font-semibold text-gray-950">
                      {t("items_already_added")}
                    </h3>
                    <p className="text-sm text-gray-500">
                      {t("items_already_added_description")}
                    </p>
                  </div>
                  <div className="space-y-4">
                    {showEditTable ? (
                      renderItemsForm(
                        [
                          ...(isEditingSaved
                            ? [
                                {
                                  tableForm: editForm,
                                  rows: editFields,
                                  countSavedAccepted: false,
                                },
                              ]
                            : []),
                          ...(fields.length > 0
                            ? [
                                {
                                  tableForm: form,
                                  rows: fields,
                                  countSavedAccepted: true,
                                },
                              ]
                            : []),
                        ],
                        onSaveAll,
                        saveEditMutation.isPending ||
                          isProcessing ||
                          isSavingAll,
                      )
                    ) : (
                      <Table columnBorders>
                        <TableHeader>
                          <TableRow>
                            <TableHead rowSpan={2} className="min-w-[170px]">
                              {t("drug")}
                            </TableHead>
                            <TableHead rowSpan={2}>{t("batch")}</TableHead>
                            <TableHead rowSpan={2}>{t("expiry")}</TableHead>
                            <TableHead rowSpan={2} className="min-w-[280px]">
                              {t("product_knowledge")}
                            </TableHead>
                            <TableHead rowSpan={2}>
                              {t("requested_qty")}
                            </TableHead>
                            <TableHead
                              rowSpan={2}
                              className="min-w-[88px] whitespace-normal"
                            >
                              {t("dvdms_dispatched_qty")}
                            </TableHead>
                            <TableHead
                              colSpan={3}
                              className="text-center border-b"
                            >
                              {t("received_qty")}
                            </TableHead>
                            <TableHead rowSpan={2}>
                              {t("receipt_shortage")}
                            </TableHead>
                            <TableHead
                              rowSpan={2}
                              className="min-w-[92px] whitespace-normal"
                            >
                              {t("remaining_qty_to_fulfill")}
                            </TableHead>
                            <TableHead rowSpan={2}>{t("status")}</TableHead>
                          </TableRow>
                          <TableRow>
                            <TableHead>{t("total")}</TableHead>
                            <TableHead>{t("good")}</TableHead>
                            <TableHead>{t("damaged")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="text-sm">
                          {savedItemGroups.flatMap((group) =>
                            group.map((item, indexInGroup) => {
                              const inwardItem = inwardItemById.get(
                                item.inward_record_item.id,
                              );
                              const remaining =
                                indexInGroup === 0
                                  ? remainingToFulfillOf(group)
                                  : undefined;

                              return (
                                <TableRow
                                  key={item.id}
                                  className="divide-x divide-gray-200"
                                >
                                  {indexInGroup === 0 && (
                                    <TableCell rowSpan={group.length}>
                                      <div className="flex flex-col whitespace-normal">
                                        <span>
                                          {item.inward_record_item.item_name ||
                                            "—"}
                                        </span>
                                        {inwardItem?.drug_id && (
                                          <span className="text-xs text-gray-500">
                                            {t("drug_id")}: {inwardItem.drug_id}
                                          </span>
                                        )}
                                      </div>
                                    </TableCell>
                                  )}
                                  <TableCell className="whitespace-nowrap">
                                    <div className="flex flex-col">
                                      <span>
                                        {item.inward_record_item.batch_number ||
                                          "—"}
                                      </span>
                                      {(() => {
                                        const unit = inwardItem?.drug_id
                                          ? unitForDrugId(inwardItem.drug_id)
                                          : undefined;
                                        return unit ? (
                                          <span className="text-xs text-gray-500">
                                            {t("pack")}: {unit.gstrUnitName} (
                                            {packSizeOf(unit)})
                                          </span>
                                        ) : null;
                                      })()}
                                    </div>
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap">
                                    {formatDate(
                                      item.inward_record_item.expiry_date,
                                    )}
                                  </TableCell>
                                  <TableCell>
                                    {/* Nothing received means no CARE product, so fall back to the drug's mapped one. */}
                                    {item.product_knowledge?.name ||
                                      (inwardItem?.drug_id
                                        ? productKnowledgeByDrugId.get(
                                            inwardItem.drug_id,
                                          )?.name
                                        : undefined) ||
                                      "—"}
                                  </TableCell>
                                  {indexInGroup === 0 && (
                                    <TableCell rowSpan={group.length}>
                                      {requestedQuantityForInwardItem(
                                        item.inward_record_item.id,
                                      ) ?? "—"}
                                    </TableCell>
                                  )}
                                  <TableCell>
                                    {item.quantity_dispatched != null
                                      ? toQuantity(item.quantity_dispatched)
                                      : "—"}
                                  </TableCell>
                                  {/* Physically received — good plus damaged. */}
                                  <TableCell>
                                    {toQuantity(item.quantity_accepted) +
                                      toQuantity(item.quantity_damaged)}
                                  </TableCell>
                                  <TableCell
                                    className={cn(
                                      toQuantity(item.quantity_accepted) > 0 &&
                                        "font-semibold text-green-700",
                                    )}
                                  >
                                    {item.quantity_accepted != null
                                      ? toQuantity(item.quantity_accepted)
                                      : "—"}
                                  </TableCell>
                                  <TableCell>
                                    {item.quantity_damaged != null
                                      ? toQuantity(item.quantity_damaged)
                                      : "—"}
                                  </TableCell>
                                  {/* Shortage — damaged plus missing, derived
                                      the same way the items form shows it. */}
                                  <TableCell>{shortageOf(item)}</TableCell>
                                  {/* What the order still needs: requested
                                        less what came in good condition. */}
                                  {indexInGroup === 0 && (
                                    <TableCell
                                      rowSpan={group.length}
                                      className={cn(
                                        !!remaining &&
                                          "font-semibold text-red-700",
                                      )}
                                    >
                                      {remaining ?? "—"}
                                    </TableCell>
                                  )}
                                  <TableCell>
                                    <Badge
                                      variant={
                                        RECORD_DELIVERY_ITEM_STATUS_VARIANTS[
                                          item.status
                                        ] ?? "secondary"
                                      }
                                    >
                                      {t(
                                        RECORD_DELIVERY_ITEM_STATUS_LABELS[
                                          item.status
                                        ] ?? item.status,
                                      )}
                                    </Badge>
                                  </TableCell>
                                </TableRow>
                              );
                            }),
                          )}
                        </TableBody>
                      </Table>
                    )}
                    {isAcknowledging && (
                      <div className="flex justify-end">
                        <Button type="button" disabled>
                          <Loader2Icon className="size-4 animate-spin" />
                          {t("record_delivery_acknowledging")}
                        </Button>
                      </div>
                    )}
                    {isCareFailure && !isAcknowledging && (
                      <p className="text-right text-sm text-red-600">
                        {t(dvdmsErrorKey(acknowledgementError))}
                      </p>
                    )}
                    {canCompleteRecordDelivery && !isEditingSaved && (
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          onClick={() =>
                            completeRecordDeliveryMutation.mutate()
                          }
                          disabled={
                            completeRecordDeliveryMutation.isPending ||
                            startEditMutation.isPending
                          }
                        >
                          {completeRecordDeliveryMutation.isPending && (
                            <Loader2Icon className="size-4 animate-spin" />
                          )}
                          {t("mark_as_completed")}
                          <ShortcutBadge actionId="mark-as" />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              )}

            {fields.length > 0 && !showEditTable && (
              <div className="space-y-4">
                {renderItemsForm(
                  [{ tableForm: form, rows: fields, countSavedAccepted: true }],
                  onSubmit,
                  isProcessing,
                )}
              </div>
            )}
          </>
        )}
      </div>
      <IssueChangedDialog
        stage={issueChanged.stage}
        onClose={issueChanged.dismiss}
      />
    </div>
  );
};

export default AddDeliveryItemsPage;
