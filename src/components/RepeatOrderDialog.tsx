import { FC, ReactNode, useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { apis } from "@/apis";
import { I18N_NAMESPACE } from "@/lib/constants";
import { listAllBatched } from "@/lib/listAllBatched";
import { useNavigate } from "@/lib/navigation";
import { careExternalOrderPath } from "@/lib/paths";
import { stashRepeatItems, toRepeatQuantity } from "@/lib/repeatOrder";
import { RequestOrder } from "@/types/requestOrder";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const VOID_ITEM_STATUSES = ["cancelled", "entered_in_error"];

type Props = {
  order: RequestOrder;
  facilityId: string;
  locationId: string;
  onClose: () => void;
};

/**
 * Confirms repeating an order: creates a new draft from it and opens that order for editing.
 *
 * @param order - The order to repeat.
 * @param facilityId - Facility the order belongs to.
 * @param locationId - Location the new order is created for.
 * @param onClose - Called on cancel or after the order is created.
 *
 * @example
 * <RepeatOrderDialog order={order} facilityId={f} locationId={l} onClose={() => setOrder(null)} />
 */
const RepeatOrderDialog: FC<Props> = ({
  order,
  facilityId,
  locationId,
  onClose,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState(t("repeat_of", { name: order.name }));

  const {
    data: items,
    isLoading: isLoadingItems,
    isError: isItemsError,
  } = useQuery({
    queryKey: ["supplyRequests", order.id, "repeat"],
    queryFn: () =>
      listAllBatched({
        url: apis.supplyRequests.path,
        params: { order: order.id },
        fetchFirstPage: apis.supplyRequests.list,
        getKey: (item) => item.id,
      }),
  });

  const itemsToRepeat = (items ?? []).filter(
    (item) => !VOID_ITEM_STATUSES.includes(item.status ?? ""),
  );

  const { mutate: repeatOrder, isPending } = useMutation({
    mutationFn: async () => {
      const newOrder = await apis.requestOrders.create(facilityId, {
        name: name.trim(),
        note: order.note ?? undefined,
        intent: order.intent,
        category: order.category,
        priority: order.priority,
        reason: order.reason,
        status: "draft",
        supplier: order.supplier?.id,
        origin: order.origin?.id,
        destination: order.destination.id,
      });
      if (order.tags.length > 0) {
        // The order already exists; a tag failure must not report it as uncreated.
        await apis.requestOrders
          .setTags(
            facilityId,
            newOrder.id,
            order.tags.map((tag) => tag.id),
          )
          .catch(() => toast.error(t("failed_to_update_tags")));
      }
      return newOrder;
    },
    onSuccess: (newOrder) => {
      stashRepeatItems(newOrder.id, {
        facilityId,
        items: itemsToRepeat.map(({ item, quantity }) => ({
          id: item.id,
          name: item.name,
          quantity: toRepeatQuantity(quantity),
        })),
      });
      queryClient.invalidateQueries({ queryKey: ["requestOrders"] });
      navigate(careExternalOrderPath(facilityId, locationId, newOrder.id));
    },
    onError: () => toast.error(t("repeat_order_failed")),
  });

  const canRepeat =
    !isPending && !isLoadingItems && !isItemsError && !!name.trim();

  return (
    <Dialog open onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent>
        <form
          className="care-dvdms-container contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (canRepeat) repeatOrder();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("repeat_order")}</DialogTitle>
            <DialogDescription>
              <Trans
                t={t}
                i18nKey="repeat_order_description"
                values={{ name: order.name }}
                components={{
                  strong: <span className="font-semibold text-gray-700" />,
                }}
              />
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-4 rounded-md bg-gray-50 p-4">
            <Detail label={t("supplier")}>
              {order.supplier?.name ?? order.origin?.name}
            </Detail>
            <Detail label={t("deliver_to")}>{order.destination.name}</Detail>
            <Detail label={t("items")}>
              {isLoadingItems
                ? t("loading")
                : isItemsError
                  ? t("repeat_items_load_failed")
                  : itemsToRepeat.length}
            </Detail>
          </div>
          <div className="space-y-2">
            <Label htmlFor="repeat-order-name">{t("new_order_name")}</Label>
            <Input
              id="repeat-order-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isPending}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={!canRepeat}>
              {isPending ? t("creating") : t("repeat_order")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/** Labelled read-only value shown in the repeat dialog. */
const Detail: FC<{ label: string; children: ReactNode }> = ({
  label,
  children,
}) => (
  <div>
    <p className="text-sm font-medium text-gray-700">{label}</p>
    <p className="font-semibold text-gray-950">{children}</p>
  </div>
);

type ByIdProps = Omit<Props, "order"> & { orderId: string };

/**
 * Like {@link RepeatOrderDialog}, but fetches the order by id first. Closes with an error toast if it cannot be loaded.
 *
 * @param orderId - Id of the order to repeat; other props are as for `RepeatOrderDialog`.
 */
export const RepeatOrderById: FC<ByIdProps> = ({ orderId, ...props }) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const { data: order, isError } = useQuery({
    queryKey: ["dvdms_request_order", props.facilityId, orderId],
    queryFn: () => apis.requestOrders.retrieve(props.facilityId, orderId),
  });
  const { onClose } = props;
  useEffect(() => {
    if (!isError) return;
    toast.error(t("repeat_order_load_failed"));
    onClose();
  }, [isError, onClose, t]);
  return order ? <RepeatOrderDialog order={order} {...props} /> : null;
};

export default RepeatOrderDialog;
