import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Home,
  MapPin,
  Search,
  X,
} from "lucide-react";
import { FC, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import { apis } from "@/apis";
import { I18N_NAMESPACE } from "@/lib/constants";
import { cn } from "@/lib/utils";
import {
  InventoryUsage,
  LocationForm,
  LocationRead,
  LocationTypeIcons,
} from "@/types/location";

interface LocationBreadcrumb {
  id: string;
  name: string;
  form: LocationForm;
}

export type LocationPickerProps = {
  facilityId: string;
  value?: LocationRead | null;
  onValueChange: (location: LocationRead | null) => void;
  /** Locations spoken for elsewhere: not selectable here. */
  excludeIds?: string[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
};

const SELECTABLE_INVENTORY_USAGES: InventoryUsage[] = ["store", "supplier"];

const isSelectableLocation = (location: LocationRead) =>
  !!location.inventory_usage &&
  SELECTABLE_INVENTORY_USAGES.includes(location.inventory_usage);

export const LocationPicker: FC<LocationPickerProps> = ({
  facilityId,
  value,
  onValueChange,
  excludeIds,
  placeholder,
  disabled = false,
  className,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const [open, setOpen] = useState(false);
  const [breadcrumbs, setBreadcrumbs] = useState<LocationBreadcrumb[]>([]);
  const [currentParent, setCurrentParent] = useState<string | undefined>(
    undefined,
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 300);
    return () => clearTimeout(timeout);
  }, [searchQuery]);

  const {
    data: locationsResponse,
    isLoading,
    error,
  } = useQuery({
    queryKey: [
      "dvdms_locations",
      facilityId,
      currentParent,
      debouncedSearchQuery,
    ],
    queryFn: () =>
      apis.locations.list(facilityId, {
        parent: currentParent ? currentParent : undefined,
        mode: "kind",
        status: "active",
        name: debouncedSearchQuery || undefined,
        mine: currentParent ? undefined : true,
      }),
    enabled: !!facilityId && open,
    placeholderData: keepPreviousData,
  });

  // The caller rebuilds this array every render, so the memo keys on contents.
  const excludeKey = (excludeIds ?? []).join(",");
  const excluded = useMemo(
    () => new Set(excludeKey ? excludeKey.split(",") : []),
    [excludeKey],
  );

  // An excluded location with children stays listed: dropping it would hide the
  // only route to the children underneath it. It just cannot be picked.
  const locations = useMemo(
    () =>
      (locationsResponse?.results || []).filter(
        (location) =>
          (isSelectableLocation(location) && !excluded.has(location.id)) ||
          location.has_children,
      ),
    [locationsResponse?.results, excluded],
  );

  const resetSearch = () => {
    setSearchQuery("");
    setDebouncedSearchQuery("");
  };

  useEffect(() => {
    if (open && value?.parent) {
      const breadcrumbChain: LocationBreadcrumb[] = [];
      let current: LocationRead | null | undefined = value.parent;

      while (current?.id) {
        breadcrumbChain.unshift({
          id: current.id,
          name: current.name,
          form: current.form,
        });
        current = current.parent;
      }

      setBreadcrumbs(breadcrumbChain);
      setCurrentParent(value.parent?.id || undefined);
    } else {
      setBreadcrumbs([]);
      setCurrentParent(undefined);
    }
  }, [open]);

  const handleLocationSelect = (location: LocationRead) => {
    const isPickable =
      isSelectableLocation(location) && !excluded.has(location.id);
    if (location.has_children) {
      setBreadcrumbs((prev) => [
        ...prev,
        { id: location.id, name: location.name, form: location.form },
      ]);
      setCurrentParent(location.id);
      if (isPickable) onValueChange(location);
      resetSearch();
    } else if (isPickable) {
      onValueChange(location);
      setOpen(false);
      resetSearch();
    }
  };

  const handleBreadcrumbClick = (index: number) => {
    const newBreadcrumbs = breadcrumbs.slice(0, index + 1);
    setBreadcrumbs(newBreadcrumbs);
    setCurrentParent(newBreadcrumbs[index].id);
    resetSearch();
  };

  const handleBackToRoot = () => {
    setBreadcrumbs([]);
    setCurrentParent(undefined);
    resetSearch();
  };

  const handleClearSelection = () => {
    onValueChange(null);
    setBreadcrumbs([]);
    setCurrentParent(undefined);
    resetSearch();
  };

  const getDisplayValue = () => {
    if (!value) {
      return (
        <span className="truncate text-gray-500">
          {placeholder || t("select_location")}
        </span>
      );
    }

    const Icon = LocationTypeIcons[value.form];

    return (
      <div className="flex items-center gap-2 min-w-0">
        <Icon className="h-4 w-4 text-gray-500 flex-shrink-0" />
        <span className="truncate">{value.name}</span>
      </div>
    );
  };

  const currentLevel = breadcrumbs[breadcrumbs.length - 1];

  const getCurrentLevelTitle = () => currentLevel?.name || t("root");

  /**
   * `Home` means the root of the tree, so it belongs on the header only while
   * the header says "Root" — drilled in, the header names a location and takes
   * that location's own icon. The breadcrumb button below keeps `Home`: it
   * really does go back to the root.
   */
  const CurrentLevelIcon = currentLevel
    ? LocationTypeIcons[currentLevel.form]
    : Home;

  return (
    <Popover
      open={open}
      onOpenChange={(newOpen) => {
        setOpen(newOpen);
        if (!newOpen) {
          resetSearch();
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            "justify-between h-9 min-h-9 px-3 py-2 w-full min-w-0",
            "hover:bg-gray-50 hover:text-gray-900",
            "focus:ring-2 focus:ring-gray-300 focus:ring-offset-2",
            "transition-all duration-200",
            disabled && "opacity-50 cursor-not-allowed",
            className,
          )}
          disabled={disabled}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {getDisplayValue()}
          </div>
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 opacity-50 transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </Button>
      </PopoverTrigger>

      <PopoverContent
        className="w-[var(--anchor-width)] min-w-[300px] max-w-[420px] p-0 shadow-lg border-0"
        align="start"
        sideOffset={4}
        onWheel={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col">
          <div className="px-4 py-3 border-b bg-gray-50">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CurrentLevelIcon className="h-4 w-4 text-gray-500 shrink-0" />
                <span className="text-sm font-medium text-gray-600 truncate">
                  {getCurrentLevelTitle()}
                </span>
                {breadcrumbs.length > 0 && (
                  <Badge variant="secondary" className="text-xs shrink-0">
                    {t("level")} {breadcrumbs.length + 1}
                  </Badge>
                )}
              </div>
              {value && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearSelection}
                  className="h-6 px-2 text-xs text-gray-500 hover:text-gray-700"
                >
                  <X className="h-3 w-3 mr-1" />
                  {t("clear")}
                </Button>
              )}
            </div>
          </div>

          {breadcrumbs.length > 0 && (
            <div className="px-4 py-2 border-b bg-gray-100">
              <div className="flex items-center gap-1 text-xs">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleBackToRoot}
                  className="h-6 px-2 text-xs hover:bg-white"
                >
                  <Home className="h-3 w-3 mr-1" />
                  {t("root")}
                </Button>
                {breadcrumbs.map((breadcrumb, index) => (
                  <div key={breadcrumb.id} className="flex items-center">
                    <ChevronRight className="h-3 w-3 mx-1 text-gray-500" />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleBreadcrumbClick(index)}
                      className="h-6 px-2 text-xs hover:bg-white"
                    >
                      {breadcrumb.name}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <Command className="border-0">
            <div className="px-3 py-2 border-b">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-500" />
                <CommandInput
                  placeholder={t("search_locations")}
                  value={searchQuery}
                  onValueChange={setSearchQuery}
                  className="pl-9 h-9 border-0 focus:ring-0"
                />
              </div>
            </div>

            <CommandList className="max-h-[300px]">
              <CommandEmpty>
                {isLoading ? (
                  <div className="p-6 space-y-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <div key={i} className="flex items-center gap-3">
                        <Skeleton className="h-4 w-4 rounded" />
                        <Skeleton className="h-4 w-3/4 rounded" />
                      </div>
                    ))}
                  </div>
                ) : error ? (
                  <div className="p-6 text-center">
                    <div className="text-gray-500 text-sm">
                      {t("failed_to_load_locations")}
                    </div>
                  </div>
                ) : searchQuery ? (
                  <div className="p-6 text-center text-gray-500">
                    <Search className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <div className="text-sm">{t("no_location_found")}</div>
                  </div>
                ) : (
                  <div className="p-6 text-center text-gray-500">
                    <MapPin className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <div className="text-sm">{t("no_locations_found")}</div>
                  </div>
                )}
              </CommandEmpty>

              <CommandGroup>
                {locations.map((location) => {
                  const Icon = LocationTypeIcons[location.form];

                  return (
                    <CommandItem
                      key={location.id}
                      value={location.name}
                      onSelect={() => handleLocationSelect(location)}
                      className="flex items-center justify-between px-3 py-3 cursor-pointer hover:bg-gray-50 hover:text-gray-900 transition-colors duration-150 border-b border-gray-200 last:border-b-0"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="flex-shrink-0">
                          <Icon className="h-5 w-5 text-gray-500" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-sm truncate">
                            {location.name}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {value?.id === location.id && (
                          <Check className="h-4 w-4 text-gray-700" />
                        )}
                        {location.has_children && (
                          <ChevronRight className="h-4 w-4 text-gray-500" />
                        )}
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default LocationPicker;
