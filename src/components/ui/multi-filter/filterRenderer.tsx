import { type ReactNode, type Ref } from "react";

import RenderFacilityUserFilter from "@/components/ui/multi-filter/facilityUserFilter";
import RenderCommandFilter from "./commandFilter";
import RenderDateFilter, { type DateFilterHandle } from "./dateFilter";
import FilterFooter from "./filterFooter";
import NavigationHelper from "./utils/navigation-helper";
import {
  FilterDateRange,
  FilterState,
  FilterUser,
  FilterValues,
  isSingleSelectFilter,
} from "./utils/Utils";

export default function FilterRenderer({
  activeFilter,
  selectedFilters,
  facilityId,
  onFilterChange,
  handleBack,
  handleClose,
  dateDraftRef,
}: {
  activeFilter: string;
  selectedFilters: Record<string, FilterState>;
  facilityId?: string;
  onFilterChange: (filterKey: string, values: FilterValues) => void;
  handleBack?: () => void;
  handleClose?: () => void;
  /** Lets the hosting menu apply an unapplied custom date range on close. */
  dateDraftRef?: Ref<DateFilterHandle>;
}) {
  const filterState = selectedFilters[activeFilter];
  const filter = filterState?.filter;
  if (!filter) return null;

  const selected = selectedFilters[filter.key].selected || [];
  const commonProps = {
    filter,
    facilityId,
    handleBack,
    handleClose,
    onFilterChange,
  };
  // Pickers opened from "Add filter" (which can close) get Clear, and Done
  // when they take several values: a single-select picker closes on a pick.
  // Inline value pickers keep the keyboard hints.
  const multiple = !isSingleSelectFilter(filter);
  const footer = (
    hints: ReactNode = (
      <NavigationHelper isActiveFilter enterToSelect canGoBack={!!handleBack} />
    ),
  ) =>
    handleClose ? (
      <FilterFooter
        multiple={multiple}
        selectedCount={Array.isArray(selected) ? selected.length : 0}
        onClear={
          filter.disableClear ? undefined : () => onFilterChange(filter.key, [])
        }
        onDone={multiple ? handleClose : undefined}
      />
    ) : (
      hints
    );

  switch (filter.type) {
    case "command":
      return (
        <>
          <RenderCommandFilter
            {...commonProps}
            selected={selected as string[]}
          />
          {footer()}
        </>
      );
    case "date":
      return (
        <RenderDateFilter
          {...commonProps}
          ref={dateDraftRef}
          selected={selected as FilterDateRange}
        />
      );
    case "facility_user":
      return (
        <>
          <RenderFacilityUserFilter
            {...commonProps}
            selectedUsers={selected as FilterUser[]}
          />
          {footer()}
        </>
      );
    default:
      return null;
  }
}
