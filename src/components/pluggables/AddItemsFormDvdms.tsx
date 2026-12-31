import { ComponentType, FC, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { Box, Check, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { HttpMethod } from "@/apis/types";
import { performSuperBatchRequest } from "@/apis/query";
import { I18N_NAMESPACE, MAX_DATAPOINTS_PER_UPSERT } from "@/lib/constants";
import {
  clearRepeatItems,
  readRepeatItems,
  RepeatItem,
} from "@/lib/repeatOrder";
import { chunk } from "@/lib/utils";
import ProductKnowledgeSelect from "@/components/ProductKnowledgeSelect";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type AddItemsFormProps = {
  requestOrderId: string;
  onSuccess: () => void;
  updateOrderStatus: (status: string) => void;
  isUpdatingOrder: boolean;
};

type Props = AddItemsFormProps & {
  __base: ComponentType<AddItemsFormProps>;
};

/**
 * Override for the core `AddItemsForm`.
 *
 * An order made with "Repeat order" starts with the earlier order's items as
 * unsaved rows, which the user edits before saving. The rows are handed over
 * once, so a refresh drops them, as it does for core's unsaved rows. Any other
 * order renders core's form.
 */
const AddItemsFormDvdms: FC<Props> = ({ __base: Base, ...props }) => {
  const [pending, setPending] = useState(() =>
    readRepeatItems(props.requestOrderId),
  );

  useEffect(
    () => clearRepeatItems(props.requestOrderId),
    [props.requestOrderId],
  );

  if (!pending) return <Base {...props} />;

  return (
    <RepeatItemsEditor
      requestOrderId={props.requestOrderId}
      initialItems={pending.items}
      facilityId={pending.facilityId}
      onSaved={() => {
        setPending(null);
        props.onSuccess();
      }}
      onCancel={() => setPending(null)}
    />
  );
};

type Row = RepeatItem & { key: number };

let nextRowKey = 0;
const toRow = (item: RepeatItem): Row => ({ ...item, key: nextRowKey++ });

type EditorProps = {
  requestOrderId: string;
  facilityId: string;
  initialItems: RepeatItem[];
  onSaved: () => void;
  onCancel: () => void;
};

/**
 * Editable list of the unsaved items from a repeated order.
 *
 * @param requestOrderId - Order the items are saved to.
 * @param facilityId - Facility the order belongs to.
 * @param initialItems - Items copied from the original order.
 * @param onSaved - Called after the items are saved.
 * @param onCancel - Called when the user abandons the edit.
 */
const RepeatItemsEditor: FC<EditorProps> = ({
  requestOrderId,
  facilityId,
  initialItems,
  onSaved,
  onCancel,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const [items, setItems] = useState(() => initialItems.map(toRow));
  const [rowToFocus, setRowToFocus] = useState<number | null>(null);

  const { mutate: saveItems, isPending } = useMutation({
    mutationFn: () =>
      performSuperBatchRequest({
        requests: chunk(items, MAX_DATAPOINTS_PER_UPSERT).map(
          (rows, index) => ({
            reference_id: `items_${index}`,
            url: "/api/v1/supply_request/upsert/",
            method: HttpMethod.POST,
            body: {
              datapoints: rows.map((row) => ({
                item: row.id,
                quantity: row.quantity,
                status: "active",
                order: requestOrderId,
              })),
            },
          }),
        ),
      }),
    onSuccess: () => {
      toast.success(t("items_saved"));
      onSaved();
    },
    onError: () => toast.error(t("repeat_items_save_failed")),
  });

  const addItem = (product?: { id: string; name: string }) => {
    if (!product) return;
    const row = toRow({ id: product.id, name: product.name, quantity: "1" });
    setItems((prev) => [...prev, row]);
    setRowToFocus(row.key);
  };

  const isValid =
    items.length > 0 &&
    items.every(
      (row) => Number.isInteger(Number(row.quantity)) && +row.quantity >= 1,
    );

  return (
    <div className="care-dvdms-container min-w-0 space-y-4">
      {items.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("item")}</TableHead>
              <TableHead>{t("quantity")}</TableHead>
              <TableHead className="w-28">{t("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((row) => (
              <TableRow key={row.key}>
                <TableCell className="font-medium text-gray-900">
                  {row.name}
                </TableCell>
                <TableCell>
                  <Input
                    type="number"
                    min={1}
                    className="w-20"
                    ref={(input) => {
                      if (input && row.key === rowToFocus) {
                        input.focus();
                        input.select();
                        setRowToFocus(null);
                      }
                    }}
                    value={row.quantity}
                    onChange={(event) =>
                      setItems((prev) =>
                        prev.map((other) =>
                          other.key === row.key
                            ? { ...other, quantity: event.target.value }
                            : other,
                        ),
                      )
                    }
                  />
                </TableCell>
                <TableCell>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      setItems((prev) =>
                        prev.filter((other) => other.key !== row.key),
                      )
                    }
                  >
                    <Trash2 />
                    {t("remove")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {items.length === 0 ? (
        <EmptyState
          icon={<Box className="text-primary size-5" />}
          title={t("no_supply_requests_found")}
          description={t("add_items_to_get_started")}
          action={
            <ProductKnowledgeSelect
              facilityId={facilityId}
              placeholder={t("add_from_item_list")}
              className="text-primary-800 border-primary-600"
              hideClearButton
              disabled={isPending}
              onChange={addItem}
            />
          }
        />
      ) : (
        <>
          <ProductKnowledgeSelect
            facilityId={facilityId}
            placeholder={t("add_item")}
            className="text-secondary-800 border-secondary-600 w-64! h-11 text-md"
            hideClearButton
            disabled={isPending}
            onChange={addItem}
          />
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={isPending}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => saveItems()}
              disabled={!isValid || isPending}
            >
              <Check />
              {isPending ? t("saving") : t("save_list")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
};

export default AddItemsFormDvdms;
