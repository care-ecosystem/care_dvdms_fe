import { memo, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { I18N_NAMESPACE } from "@/lib/constants";
import { formatLookupId, formatQuantity, parseLookupId } from "@/lib/utils";
import Autocomplete from "@/components/ui/autocomplete";
import { TableCell, TableRow } from "@/components/ui/table";
import { DvdmsLookupDrug, DvdmsLookupSubgroup } from "@/types/dvdmsLookup";
import { DvdmsProductMapping } from "@/types/productMapping";
import { RecordItemOrderDrug } from "@/types/recordOrderItem";
import { SupplyRequest } from "@/types/supplyRequest";

type Option = { label: string; value: string };

export type RowSelection = {
  groupId?: number;
  subgroupId?: number;
  drug?: RecordItemOrderDrug;
};

export type CatalogDrugs = {
  options: Option[];
  byValue: Map<string, DvdmsLookupDrug>;
};

const SUGGESTION_OPTION_PREFIX = "suggestion:";
const EMPTY_OPTIONS: Option[] = [];

/**
 * DVDMS reuses an item id for different drugs (they differ by brand id), so
 * the id alone cannot key or identify a catalogue option.
 */
const drugOptionValue = (id: string | number, brandId: string | number) =>
  `${id}:${brandId}`;

export const toCatalogDrugs = (drugs: DvdmsLookupDrug[]): CatalogDrugs => {
  const options: Option[] = [];
  const byValue = new Map<string, DvdmsLookupDrug>();
  for (const drug of drugs) {
    const value = drugOptionValue(
      drug.hstnum_item_id,
      drug.hstnum_itembrand_id ?? drug.hstnum_item_id,
    );
    if (byValue.has(value)) continue;
    byValue.set(value, drug);
    options.push({ label: drug.hststr_item_name, value });
  }
  return { options, byValue };
};

const lookupDrugToSelection = (drug: DvdmsLookupDrug): RecordItemOrderDrug => ({
  id: String(drug.hstnum_item_id),
  name: drug.hststr_item_name,
  brand_id: String(drug.hstnum_itembrand_id ?? drug.hstnum_item_id),
  group_id: String(drug.hstnum_group_id),
  sub_group_id: String(drug.hstnum_subgroup_id),
  unit_id: String(drug.gnum_inventory_unitid),
  drug_category: drug.sstnum_item_cat_no,
});

type MappingSource = { mapping: DvdmsProductMapping; heading: string };

const suggestionOption = (source: MappingSource, label: string): Option => ({
  label: `${source.heading}: ${label}`,
  value: `${SUGGESTION_OPTION_PREFIX}${source.mapping.id}`,
});

type RequestedItemRowProps = {
  item: SupplyRequest;
  isViewOnly: boolean;
  instituteReady: boolean;
  selection: RowSelection | undefined;
  existingDrug: RecordItemOrderDrug | undefined;
  defaultMapping: DvdmsProductMapping | undefined;
  baseGroupOptions: Option[];
  subgroups: DvdmsLookupSubgroup[] | undefined;
  catalog: CatalogDrugs | undefined;
  isGroupsLoading: boolean;
  isSubgroupsLoading: boolean;
  isDrugsLoading: boolean;
  groupLabel: (groupId: number) => string;
  subgroupLabel: (groupId: number, subgroupId: number) => string;
  onSelectionChange: (itemId: string, selection: RowSelection) => void;
  ensureGroupsLoaded: () => void;
  ensureSubgroupsLoaded: (groupId: number) => void;
  ensureDrugsLoaded: (groupId: number, subgroupId?: number) => void;
};

/** One requested item and its drug mapping. `onSelectionChange` replaces the row's whole selection. */
const RequestedItemRow = ({
  item,
  isViewOnly,
  instituteReady,
  selection,
  existingDrug,
  defaultMapping,
  baseGroupOptions,
  subgroups,
  catalog,
  isGroupsLoading,
  isSubgroupsLoading,
  isDrugsLoading,
  groupLabel,
  subgroupLabel,
  onSelectionChange,
  ensureGroupsLoaded,
  ensureSubgroupsLoaded,
  ensureDrugsLoaded,
}: RequestedItemRowProps) => {
  const { t } = useTranslation(I18N_NAMESPACE);

  const selectedGroupId = selection?.groupId;
  const selectedSubgroupId = selection?.subgroupId;
  const selectedDrug = selection?.drug;
  const selectedDrugId = selectedDrug?.id ?? "";
  const selectedDrugOptionValue = selectedDrug
    ? drugOptionValue(selectedDrug.id, selectedDrug.brand_id)
    : "";

  const readOnlyDrug = existingDrug ?? selectedDrug;
  const readOnlyGroupId = parseLookupId(readOnlyDrug?.group_id);
  const readOnlySubgroupId = parseLookupId(readOnlyDrug?.sub_group_id);

  const mappingSources = useMemo<MappingSource[]>(
    () =>
      defaultMapping
        ? [{ mapping: defaultMapping, heading: t("default_mapping") }]
        : [],
    [defaultMapping, t],
  );

  const suggestionFromOptionValue = (value: string) =>
    value.startsWith(SUGGESTION_OPTION_PREFIX)
      ? mappingSources.find(
          (source) =>
            `${SUGGESTION_OPTION_PREFIX}${source.mapping.id}` === value,
        )?.mapping
      : undefined;

  const appliedSuggestion = selectedDrugId
    ? mappingSources.find(
        (source) =>
          source.mapping.eaushadhi_drug_details.id === selectedDrugId &&
          String(source.mapping.eaushadhi_drug_details.brand_id) ===
            selectedDrug?.brand_id,
      )?.mapping
    : undefined;
  const appliedSuggestionOptionValue =
    appliedSuggestion && `${SUGGESTION_OPTION_PREFIX}${appliedSuggestion.id}`;

  const groupAutocompleteOptions = useMemo(() => {
    const options = [
      ...mappingSources
        .map((source) => {
          const groupId = parseLookupId(
            source.mapping.eaushadhi_drug_details.group_id,
          );
          return groupId === undefined
            ? undefined
            : suggestionOption(source, groupLabel(groupId));
        })
        .filter((option) => !!option),
      ...baseGroupOptions,
    ];
    if (
      selectedGroupId !== undefined &&
      !options.some((option) => option.value === String(selectedGroupId))
    ) {
      options.push({
        label: groupLabel(selectedGroupId),
        value: String(selectedGroupId),
      });
    }
    return options;
  }, [mappingSources, baseGroupOptions, selectedGroupId, groupLabel]);

  const subgroupAutocompleteOptions = useMemo(() => {
    const options = [
      ...mappingSources
        .map((source) => {
          const drug = source.mapping.eaushadhi_drug_details;
          const groupId = parseLookupId(drug.group_id);
          const subgroupId = parseLookupId(drug.sub_group_id);
          return groupId === undefined || subgroupId === undefined
            ? undefined
            : suggestionOption(source, subgroupLabel(groupId, subgroupId));
        })
        .filter((option) => !!option),
      ...(subgroups ?? []).map((subgroup) => ({
        label: subgroup.hststrSubgroupName,
        value: String(subgroup.hstnumSubgroupId),
      })),
    ];
    if (
      selectedSubgroupId !== undefined &&
      !options.some((option) => option.value === String(selectedSubgroupId))
    ) {
      options.push({
        label:
          selectedGroupId !== undefined
            ? subgroupLabel(selectedGroupId, selectedSubgroupId)
            : String(selectedSubgroupId),
        value: String(selectedSubgroupId),
      });
    }
    return options;
  }, [
    mappingSources,
    subgroups,
    selectedGroupId,
    selectedSubgroupId,
    subgroupLabel,
  ]);

  const drugAutocompleteOptions = useMemo(() => {
    const suggestions = mappingSources.map((source) =>
      suggestionOption(source, source.mapping.eaushadhi_drug_details.name),
    );
    const needsSelected =
      !!selectedDrugOptionValue &&
      !catalog?.byValue.has(selectedDrugOptionValue);
    if (suggestions.length === 0 && !needsSelected)
      return catalog?.options ?? EMPTY_OPTIONS;
    return [
      ...suggestions,
      ...(catalog?.options ?? EMPTY_OPTIONS),
      ...(needsSelected
        ? [
            {
              label: selectedDrug?.name ?? selectedDrugId,
              value: selectedDrugOptionValue,
            },
          ]
        : []),
    ];
  }, [
    mappingSources,
    catalog,
    selectedDrug?.name,
    selectedDrugId,
    selectedDrugOptionValue,
  ]);

  const applySuggestion = (mapping: DvdmsProductMapping) => {
    const drug = mapping.eaushadhi_drug_details;
    const groupId = parseLookupId(drug.group_id);
    const subgroupId = parseLookupId(drug.sub_group_id);
    onSelectionChange(item.id, { groupId, subgroupId, drug });
    if (groupId !== undefined) {
      ensureSubgroupsLoaded(groupId);
      ensureDrugsLoaded(groupId, subgroupId);
    }
  };

  const handleGroupChange = (value: string) => {
    const suggestion = suggestionFromOptionValue(value);
    if (suggestion) {
      applySuggestion(suggestion);
      return;
    }
    const groupId = value ? Number(value) : undefined;
    onSelectionChange(item.id, { groupId });
    if (groupId !== undefined) ensureSubgroupsLoaded(groupId);
  };

  const handleSubgroupChange = (value: string) => {
    const suggestion = suggestionFromOptionValue(value);
    if (suggestion) {
      applySuggestion(suggestion);
      return;
    }
    if (selectedGroupId === undefined) return;
    const subgroupId = value ? Number(value) : undefined;
    onSelectionChange(item.id, { groupId: selectedGroupId, subgroupId });
    ensureDrugsLoaded(selectedGroupId, subgroupId);
  };

  const handleCatalogDrugChange = (value: string) => {
    if (!value) {
      onSelectionChange(item.id, {
        groupId: selectedGroupId,
        subgroupId: selectedSubgroupId,
      });
      return;
    }
    const suggestion = suggestionFromOptionValue(value);
    if (suggestion) {
      applySuggestion(suggestion);
      return;
    }
    const drug = catalog?.byValue.get(value);
    if (!drug) return;
    onSelectionChange(item.id, {
      groupId: selectedGroupId,
      subgroupId: selectedSubgroupId,
      drug: lookupDrugToSelection(drug),
    });
  };

  return (
    <TableRow>
      <TableCell className="align-top whitespace-normal break-words">
        <div className="text-xs text-gray-500 mb-3"> </div>
        {item.item.name}
        <div className="text-xs text-gray-500 mt-1"> </div>
      </TableCell>
      <TableCell className="align-top whitespace-normal break-words">
        <div className="text-xs text-gray-500 mb-3"> </div>
        {item.item.category?.title ?? "—"}
        <div className="text-xs text-gray-500 mt-1"> </div>
      </TableCell>
      <TableCell className="align-top whitespace-normal">
        <div className="text-xs text-gray-500 mb-3"> </div>
        <span className="whitespace-nowrap">
          {formatQuantity(item.quantity)}
        </span>{" "}
        <span className="break-words">{item.item.base_unit?.display}</span>
        <div className="text-xs text-gray-500 mt-1"> </div>
      </TableCell>
      {isViewOnly ? (
        <>
          <TableCell className="align-top">
            <div className="text-xs text-gray-500 mb-3"> </div>
            <div className="whitespace-normal break-words">
              {readOnlyGroupId !== undefined
                ? groupLabel(readOnlyGroupId)
                : formatLookupId(readOnlyDrug?.group_id)}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              {readOnlyGroupId !== undefined
                ? `${t("group_id")}: ${readOnlyGroupId}`
                : " "}
            </div>
          </TableCell>
          <TableCell className="align-top">
            <div className="text-xs text-gray-500 mb-3"> </div>
            {/* DVDMS sends "0" for no subgroup. */}
            <div className="whitespace-normal break-words">
              {readOnlyGroupId !== undefined && readOnlySubgroupId !== undefined
                ? subgroupLabel(readOnlyGroupId, readOnlySubgroupId)
                : "—"}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              {readOnlySubgroupId !== undefined
                ? `${t("sub_group_id")}: ${readOnlySubgroupId}`
                : " "}
            </div>
          </TableCell>
          <TableCell className="align-top">
            <div className="text-xs text-gray-500 mb-3"> </div>
            <div
              className="whitespace-normal break-words"
              title={readOnlyDrug?.name}
            >
              {readOnlyDrug?.name ?? "—"}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              {readOnlyDrug ? `${t("drug_id")}: ${readOnlyDrug.id}` : " "}
            </div>
          </TableCell>
        </>
      ) : (
        <>
          <TableCell className="align-top">
            <div className="text-xs text-gray-500 mb-3"> </div>
            <div className="w-full min-w-0">
              <Autocomplete
                className="h-8 w-full"
                value={
                  selectedGroupId !== undefined ? String(selectedGroupId) : ""
                }
                selectedOptionValue={appliedSuggestionOptionValue}
                onChange={handleGroupChange}
                onOpenChange={(open) => {
                  if (open) ensureGroupsLoaded();
                }}
                isLoading={isGroupsLoading}
                disabled={!instituteReady}
                placeholder="—"
                inputPlaceholder={t("search_group")}
                noOptionsMessage={t("no_groups_found")}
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
            <div className="text-xs text-gray-500 mb-3"> </div>
            <div className="w-full min-w-0">
              <Autocomplete
                className="h-8 w-full"
                value={
                  selectedSubgroupId !== undefined
                    ? String(selectedSubgroupId)
                    : ""
                }
                selectedOptionValue={appliedSuggestionOptionValue}
                onChange={handleSubgroupChange}
                onOpenChange={(open) => {
                  if (open && selectedGroupId !== undefined)
                    ensureSubgroupsLoaded(selectedGroupId);
                }}
                isLoading={isSubgroupsLoading}
                disabled={selectedGroupId === undefined}
                placeholder="—"
                inputPlaceholder={t("search_subgroup")}
                noOptionsMessage={t("no_subgroups_found")}
                options={subgroupAutocompleteOptions}
              />
            </div>
            <div className="text-xs text-gray-500 mt-1">
              {selectedSubgroupId !== undefined
                ? `${t("sub_group_id")}: ${selectedSubgroupId}`
                : " "}
            </div>
          </TableCell>
          <TableCell className="align-top">
            <div className="text-xs text-gray-500 mb-3"> </div>
            <div className="w-full min-w-0">
              <Autocomplete
                className="h-8 w-full"
                value={selectedDrugOptionValue}
                selectedOptionValue={appliedSuggestionOptionValue}
                onChange={handleCatalogDrugChange}
                onOpenChange={(open) => {
                  if (open && selectedGroupId !== undefined)
                    ensureDrugsLoaded(selectedGroupId, selectedSubgroupId);
                }}
                isLoading={isDrugsLoading}
                disabled={selectedGroupId === undefined}
                placeholder="—"
                inputPlaceholder={t("search_drug")}
                noOptionsMessage={t("no_drugs_found")}
                options={drugAutocompleteOptions}
              />
            </div>
            <div className="text-xs text-gray-500 mt-1">
              {selectedDrugId ? `${t("drug_id")}: ${selectedDrugId}` : " "}
            </div>
          </TableCell>
        </>
      )}
    </TableRow>
  );
};

export default memo(RequestedItemRow);
