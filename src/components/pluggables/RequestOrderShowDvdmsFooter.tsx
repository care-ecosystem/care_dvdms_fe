import { useNavigate } from "@/lib/navigation";
import {
  ComponentType,
  FC,
  MouseEvent,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BadgeCheck, Loader2Icon, Send } from "lucide-react";
import { toast } from "sonner";

import { apis } from "@/apis";
import {
  I18N_NAMESPACE,
  LIST_FETCH_LIMIT,
  REQUEST_ORDER_STATUS_POLL_INTERVAL_MS,
} from "@/lib/constants";
import { formatKeyboardShortcut } from "@/lib/keyboardShortcutUtils";
import { dvdmsRecordPath } from "@/lib/paths";
import { isOutwardWithDvdms, RecordOrder } from "@/types/recordOrder";
import { Button } from "@/components/ui/button";
import { KeyboardShortcutBadge } from "@/components/keyboardShortcutComponents";
import useDvdmsOrder from "@/hooks/useDvdmsOrder";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import useRecordInwardDeliveries, {
  areAllIssuesDelivered,
} from "@/hooks/useRecordInwardDeliveries";
import { getRecordOrderName } from "@/utils/pluginConfig";

type RequestOrderShowProps = {
  facilityId: string;
  locationId: string;
  requestOrderId: string;
  internal: boolean;
};

type Props = RequestOrderShowProps & {
  /** Injected by the core override registry — the component being replaced. */
  __base: ComponentType<RequestOrderShowProps>;
};

type BarProps = {
  facilityId: string;
  locationId: string;
  requestOrderId: string;
  instituteId?: string;
  recordOrder?: RecordOrder;
  recordOrdersLoaded: boolean;
};

/**
 * Override for the core `RequestOrderShow` page.
 *
 * Renders the core page untouched and floats a compact action bar over it —
 * the same shape core uses for the "invoice created / back to appointment"
 * alert — active for a DVDMS order (mapped store and supplier, or an existing
 * record order). Decided from data, not the URL: core's edit page drops query
 * params.
 *
 * The bar creates the record order straight from this order — skipping the
 * DVDMS link order form, since the supplier and store are taken from the
 * configured mappings — and lands on its drug mapping page. Once a record
 * order exists, it turns into a confirmation that links to it.
 */
const RequestOrderShowDvdmsFooter: FC<Props> = ({ __base: Base, ...props }) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const { facilityId, locationId, requestOrderId } = props;

  const {
    canUse,
    isPermissionsLoading,
    isPermissionsError,
    institute,
    recordOrder,
    recordOrdersLoaded,
    isDvdmsOrder,
    isUnverified,
  } = useDvdmsOrder(facilityId, locationId, requestOrderId);
  const showBar = isDvdmsOrder;

  // Only users who can use DVDMS are held to its flow; until permissions are
  // known, block rather than let one through.
  const blockDelivery =
    isPermissionsLoading ||
    isPermissionsError ||
    (canUse && (isDvdmsOrder || isUnverified));

  /**
   * Blocks core's "Create Delivery Order" action while the order is being
   * supplied through DVDMS: a delivery raised here would not be tied to a
   * DVDMS issue, so the received quantities could never be reconciled.
   *
   * Core renders that action inline in `RequestOrderShow`, and only whole
   * registered components can be overridden, so it is intercepted by its link
   * instead — /inventory/external/deliveries/<tab>/new?supplyOrder=<id>.
   * Capture phase, so core's own handler never runs; this also covers core's
   * keyboard shortcut, which triggers the same link with a real click.
   */
  const blockCoreDeliveryCreation = (event: MouseEvent<HTMLDivElement>) => {
    const deliveryLink = (event.target as HTMLElement).closest?.(
      'a[href*="/deliveries/"][href*="supplyOrder="]',
    );
    if (!deliveryLink) return;

    event.preventDefault();
    event.stopPropagation();
    toast.error(t("use_dvdms_flow"));
  };

  return (
    <>
      {/* Inline padding, not a utility class: the core page is outside the
          plugin's Tailwind scope, so plugin utilities would not resolve here. */}
      <div
        style={showBar ? { paddingBottom: "7rem" } : undefined}
        onClickCapture={blockDelivery ? blockCoreDeliveryCreation : undefined}
      >
        <Base {...props} />
      </div>
      {showBar && (
        <DvdmsFooterBar
          facilityId={facilityId}
          locationId={locationId}
          requestOrderId={requestOrderId}
          instituteId={institute?.id}
          recordOrder={recordOrder}
          recordOrdersLoaded={recordOrdersLoaded}
        />
      )}
    </>
  );
};

/** Context the bar's shortcuts are configured under in keyboardShortcuts.json. */
const SHORTCUT_CONTEXT = "facility:inventory";
/** Before the order has been sent. */
const SEND_TO_DVDMS_ACTION = "link-order-eaushadhi";
/** After it has — the bar becomes a link into DVDMS. */
const VIEW_IN_DVDMS_ACTION = "linked-order-eaushadhi";

const DvdmsFooterBar: FC<BarProps> = ({
  facilityId,
  locationId,
  requestOrderId,
  instituteId,
  recordOrder,
  recordOrdersLoaded,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Polled until submitted: core's invalidation after approval has not proved
  // reliable across the plugin boundary.
  const { data: requestOrder } = useQuery({
    queryKey: ["requestOrders", requestOrderId],
    queryFn: () => apis.requestOrders.retrieve(facilityId, requestOrderId),
    refetchInterval: (query) =>
      query.state.data?.status === "pending"
        ? false
        : REQUEST_ORDER_STATUS_POLL_INTERVAL_MS,
  });

  /**
   * The push to DVDMS, once the record order has one. A record order still in
   * draft or pending has nothing on the DVDMS side yet.
   */
  const { data: outwardData } = useQuery({
    queryKey: ["dvdms_record_order_outward", instituteId, recordOrder?.id],
    queryFn: () =>
      apis.recordOrderOutward.list(instituteId!, recordOrder!.id, {
        limit: 1,
        ordering: "-created_date",
      }),
    enabled: !!instituteId && !!recordOrder?.id,
  });

  /**
   * A record order still in draft or pending, or one whose push failed, leaves core's own actions alone.
   */
  const outward = outwardData?.results?.[0];
  const isSentToDvdms = isOutwardWithDvdms(outward?.status);

  /**
   * The deliveries raised against this order.
   */
  const { inwardRecords, deliveriesByInwardId } = useRecordInwardDeliveries(
    instituteId,
    outward?.id,
  );

  /**
   * Until every DVDMS issue has been acknowledged the order has not actually
   * been supplied, so completing it in CARE would be a lie. This is the same
   * condition the DVDMS record order page puts on its own "Mark as completed".
   */
  const allIssuesAcknowledged = areAllIssuesDelivered(
    inwardRecords,
    deliveriesByInwardId,
  );

  /**
    * Blocks core's "mark as draft / completed / entered in error / abandoned" , if order is sent to dvdms & allows if delivery is completed
   */
  useEffect(() => {
    const blockedActions = [
      ...(allIssuesAcknowledged
        ? []
        : [
            {
              iconClass: "care-l-play", // mark as completed
              message: isSentToDvdms
                ? "order_sent_to_dvdms_acknowledge_to_complete"
                : "order_not_acknowledged_cannot_complete",
            },
          ]),
      ...(isSentToDvdms
        ? [
            { iconClass: "care-l-pause", message: "order_sent_to_dvdms_locked" }, // mark as draft
            {
              iconClass: "care-l-exclamation-circle", // mark as entered in error
              message: "order_sent_to_dvdms_locked",
            },
            { iconClass: "care-l-ban", message: "order_sent_to_dvdms_locked" }, // mark as abandoned
          ]
        : []),
    ];

    if (blockedActions.length === 0) return;

    const blockStatusChange = (event: globalThis.MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const menuItem = target?.closest?.('[role="menuitem"]');
      if (!menuItem) return;
      const blockedAction = blockedActions.find(({ iconClass }) =>
        menuItem.querySelector(`.${iconClass}`),
      );
      if (!blockedAction) return;

      event.preventDefault();
      event.stopPropagation();
      toast.error(t(blockedAction.message));
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    };

    document.addEventListener("click", blockStatusChange, true);
    return () => document.removeEventListener("click", blockStatusChange, true);
  }, [isSentToDvdms, allIssuesAcknowledged, t]);

  // Core has no "approved" state for a request order: `pending` is the
  // submitted order, which is what DVDMS accepts. A draft has to be submitted
  // first — the same rule the DVDMS link order form applies.
  const isSubmitted = requestOrder?.status === "pending";

  // Same mapping rules as the DVDMS link order form's submit.
  const { mutate: createRecordOrder, isPending: isCreating } = useMutation({
    mutationFn: async () => {
      const [suppliers, stores] = await Promise.all([
        apis.supplierMappings.list(instituteId!),
        apis.dvdmsInstituteStores.list(facilityId, instituteId!, {
          limit: LIST_FETCH_LIMIT,
        }),
      ]);
      const supplierMapping = requestOrder!.supplier
        ? suppliers.results.find(
            (item) => item.supplier?.id === requestOrder!.supplier!.id,
          )
        : undefined;
      if (!supplierMapping) {
        throw new Error(
          "No DVDMS supplier mapping configured for this supplier.",
        );
      }
      const storeMapping = stores.results.find(
        (item) => item.store.id === locationId,
      );
      if (!storeMapping) {
        throw new Error("No DVDMS store mapping configured for this location.");
      }
      return apis.recordOrders.create(instituteId!, {
        name: getRecordOrderName(requestOrder!.name),
        order: requestOrderId,
        institute_store: storeMapping.id,
        institute_supplier: supplierMapping.id,
        status: "draft",
      });
    },
    onSuccess: (createdRecordOrder) => {
      toast.success(t("record_order_created_successfully"));
      queryClient.invalidateQueries({ queryKey: ["dvdms_record_orders"] });
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_order_status", instituteId, requestOrderId],
      });
      navigate(
        dvdmsRecordPath(
          facilityId,
          locationId,
          requestOrderId,
          createdRecordOrder.id,
        ),
      );
    },
    onError: () => toast.error(t("failed_to_create_record_order")),
  });

  const canSend =
    !!recordOrder ||
    (isSubmitted && !!instituteId && recordOrdersLoaded && !isCreating);

  const handleClick = () =>
    recordOrder
      ? navigate(
          dvdmsRecordPath(
            facilityId,
            locationId,
            requestOrderId,
            recordOrder.id,
          ),
        )
      : createRecordOrder();

  /**
   * Sending and viewing are separate actions with their own keys, so the badge
   * names whichever one the bar is currently offering.
   *
   * The plugin's own pages get their shortcuts from `ShortcutProvider`, but
   * this bar renders inside core's page, outside that provider, where
   * `useShortcuts` throws — which is why the badge here was commented out.
   * Registering the actions directly avoids the provider entirely. The other
   * `facility:inventory` keys are deliberately left without a handler: the
   * hook only calls `preventDefault` for an action it has one for, so core's
   * own shortcuts on this page keep working.
   */
  const activeAction = recordOrder
    ? VIEW_IN_DVDMS_ACTION
    : SEND_TO_DVDMS_ACTION;

  // Both keys are registered, but each only does anything in its own state —
  // "v" must not send an order that has not been sent yet. Routed through a
  // ref so the handlers object stays stable: the hook re-attaches its document
  // listeners whenever it changes, and this bar re-renders on a poll.
  const actionRef = useRef<(action: string) => void>(undefined);
  actionRef.current = (action) => {
    if (action === activeAction && canSend) handleClick();
  };
  const shortcutHandlers = useMemo(
    () => ({
      [SEND_TO_DVDMS_ACTION]: () => actionRef.current?.(SEND_TO_DVDMS_ACTION),
      [VIEW_IN_DVDMS_ACTION]: () => actionRef.current?.(VIEW_IN_DVDMS_ACTION),
    }),
    [],
  );

  const { shortcuts } = useKeyboardShortcuts(
    [SHORTCUT_CONTEXT],
    {},
    shortcutHandlers,
  );
  const activeShortcutKey = shortcuts.find(
    (shortcut) => shortcut.action === activeAction,
  )?.key;

  return (
    <div className="care-dvdms-container">
      {/* Inline max-width, not max-w-xl: the plugin's scoped Tailwind theme
          does not define the --container-* variables that utility resolves
          to, so the bar would stretch the full viewport width. */}
      <div
        className="fixed bottom-6 inset-x-4 z-50 mx-auto rounded-lg border border-gray-200 bg-white shadow-lg"
        style={{ maxWidth: "36rem" }}
      >
        <div className="flex items-center justify-between gap-0">
          <div
            className={`flex flex-1 items-center gap-2 rounded-l-lg border p-4 ${
              recordOrder
                ? "border-green-200 bg-green-50"
                : "border-gray-200 bg-gray-50"
            }`}
          >
            {recordOrder ? (
              <BadgeCheck className="size-5 shrink-0 text-green-600" />
            ) : (
              <Send className="size-5 shrink-0 text-primary-700" />
            )}
            <span
              className={`font-semibold ${
                recordOrder ? "text-green-900" : "text-gray-900"
              }`}
            >
              {recordOrder
                ? t("order_sent_to_dvdms")
                : isSubmitted
                  ? t("confirm_and_send_to_dvdms")
                  : t("approve_order_before_sending")}
            </span>
          </div>
          <div className="flex items-center rounded-r-lg bg-white p-2 pl-0">
            <Button
              type="button"
              variant="primary"
              className="ml-2 shadow"
              onClick={handleClick}
              disabled={!canSend}
            >
              {isCreating ? (
                <Loader2Icon className="mr-2 size-4 animate-spin" />
              ) : recordOrder ? (
                <ArrowRight className="mr-2 size-4" />
              ) : (
                <Send className="mr-2 size-4" />
              )}
              {recordOrder ? t("view_in_dvdms") : t("send_order_to_dvdms")}
              {/* Not `ShortcutBadge`: that reads the key through
                  `ShortcutProvider`, which this bar is not inside. */}
              <KeyboardShortcutBadge
                shortcut={
                  activeShortcutKey
                    ? formatKeyboardShortcut(activeShortcutKey)
                    : undefined
                }
                actionId={activeAction}
                variant="primary"
              />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default RequestOrderShowDvdmsFooter;
