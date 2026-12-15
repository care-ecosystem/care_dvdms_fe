import {
  ComponentType,
  FC,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { RequestOrder } from "@/types/requestOrder";
import RepeatOrderDialog from "@/components/RepeatOrderDialog";
import RepeatOrderMenu from "@/components/RepeatOrderMenu";

type RequestOrderTableProps = {
  requests: RequestOrder[];
  isLoading: boolean;
  facilityId: string;
  locationId: string;
  internal: boolean;
  isRequester: boolean;
};

type Props = RequestOrderTableProps & {
  /** Injected by the core override registry — the component being replaced. */
  __base: ComponentType<RequestOrderTableProps>;
};

type Slot = { element: HTMLElement; order: RequestOrder };

const SLOT_ATTRIBUTE = "data-repeat-order-slot";

/**
 * Override for the core `RequestOrderTable` on the external outgoing list.
 *
 * Renders core's table untouched and adds a three-dot menu with "Repeat
 * order" after "See details" in each row, by portaling into the row's last
 * cell. Rows are matched to `requests` by position, so it relies on core
 * rendering one row per order with the actions in the last cell, and adds no
 * menus when the row count differs (loading or empty state).
 */
const RequestOrderTableDvdms: FC<Props> = ({ __base: Base, ...props }) => {
  const { requests, isLoading, isRequester, facilityId, locationId } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [orderToRepeat, setOrderToRepeat] = useState<RequestOrder | null>(null);

  const syncSlots = useCallback(() => {
    const rows = containerRef.current?.querySelectorAll("tbody tr") ?? [];
    const next: Slot[] = [];
    if (isRequester && !isLoading && rows.length === requests.length) {
      rows.forEach((row, index) => {
        const cell = row.querySelector("td:last-child");
        if (!cell) return;
        let element = cell.querySelector<HTMLElement>(`[${SLOT_ATTRIBUTE}]`);
        if (!element) {
          element = document.createElement("span");
          element.setAttribute(SLOT_ATTRIBUTE, "");
          element.style.marginLeft = "0.5rem";
          cell.appendChild(element);
        }
        next.push({ element, order: requests[index] });
      });
    }
    setSlots((prev) =>
      prev.length === next.length &&
      prev.every(
        (slot, i) =>
          slot.element === next[i].element && slot.order === next[i].order,
      )
        ? prev
        : next,
    );
  }, [requests, isLoading, isRequester]);

  useEffect(() => {
    syncSlots();
    const container = containerRef.current;
    if (!container) return;
    const observer = new MutationObserver(syncSlots);
    observer.observe(container, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [syncSlots]);

  return (
    <>
      <div ref={containerRef}>
        <Base {...props} />
      </div>
      {slots.map(({ element, order }) =>
        createPortal(
          <RepeatOrderMenu onRepeat={() => setOrderToRepeat(order)} />,
          element,
          order.id,
        ),
      )}
      {orderToRepeat && (
        <RepeatOrderDialog
          key={orderToRepeat.id}
          order={orderToRepeat}
          facilityId={facilityId}
          locationId={locationId}
          onClose={() => setOrderToRepeat(null)}
        />
      )}
    </>
  );
};

export default RequestOrderTableDvdms;
