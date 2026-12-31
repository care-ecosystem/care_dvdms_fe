import { useNavigate } from "@/lib/navigation";
import {
  FC,
  SyntheticEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2Icon, PlusIcon, XIcon } from "lucide-react";

import { apis } from "@/apis";
import { performSuperBatchRequest } from "@/apis/query";
import { HttpMethod } from "@/apis/types";
import { I18N_NAMESPACE } from "@/lib/constants";
import { LocationPicker } from "@/components/LocationPicker";
import { EaushadhiStorePicker } from "@/components/EaushadhiStorePicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { DvdmsFacilityConfig, DvdmsSupplierMapping } from "@/types/dvdmsConfig";
import { DvdmsInstitutePayload } from "@/types/dvdmsInstitute";
import { DvdmsLookupStore } from "@/types/dvdmsLookup";
import { DvdmsStoreMeta } from "@/types/dvdmsStore";
import { LocationRead } from "@/types/location";

const getErrorMessage = (error: unknown) =>
  (error as { message?: string })?.message;

const SHOW_SUBSTORES = true;
const ID_CHANGE_WARNING_DELAY_MS = 600;
const EMPTY_STORES: DvdmsLookupStore[] = [];
const EMPTY_MAPPING: DvdmsSupplierMapping = {
  eaushadhi_store_id: "",
  eaushadhi_store_name: "",
  eaushadhi_warehouse_id: "",
  eaushadhi_warehouse_name: "",
  location: null,
};

type DvdmsConfigureSheetProps = {
  facilityId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const DvdmsConfigureSheet: FC<DvdmsConfigureSheetProps> = ({
  facilityId,
  open,
  onOpenChange,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: facility } = useQuery({
    queryKey: ["facility", facilityId],
    queryFn: () => apis.facilities.get(facilityId),
  });

  const { data: institute } = useQuery({
    queryKey: ["dvdms_institute", facilityId],
    queryFn: () => apis.institutes.get(facilityId),
  });
  const hasInstitute = !!institute;
  const [areMappingsCleared, setAreMappingsCleared] = useState(false);
  const [isIdChangeWarningOpen, setIsIdChangeWarningOpen] = useState(false);
  const [isWarningPending, setIsWarningPending] = useState(false);
  const [areIdsEdited, setAreIdsEdited] = useState(false);
  const showMappings = hasInstitute && !areMappingsCleared && !areIdsEdited;
  const [removedStoreIds, setRemovedStoreIds] = useState<string[]>([]);

  const { data: stores } = useQuery({
    queryKey: ["dvdms_lookup_stores", institute?.id],
    queryFn: () => apis.institutes.lookupStores(institute!.id),
    enabled: hasInstitute,
  });
  const storeOptions = stores ?? EMPTY_STORES;

  const storeMeta = (storeId: string): DvdmsStoreMeta | undefined => {
    const store = storeOptions.find(
      (option) => String(option.hstnumStoreId) === storeId,
    );
    return (
      store && {
        sststrTypeName: store.sststrTypeName,
        hstnumParentStoreId: store.hstnumParentStoreId,
        hststrParentStoreName: store.hststrParentStoreName,
        parentTypeName: store.parentTypeName,
      }
    );
  };

  const { data: defaultStoreMappingsData } = useQuery({
    queryKey: ["dvdms_store_mappings", facilityId, institute?.id, "default"],
    queryFn: () =>
      apis.storeMappings.list(facilityId, institute!.id, { is_default: true }),
    enabled: hasInstitute,
  });

  const { data: substoreMappingsData } = useQuery({
    queryKey: ["dvdms_store_mappings", facilityId, institute?.id, "substores"],
    queryFn: () =>
      apis.storeMappings.list(facilityId, institute!.id, {
        is_default: false,
      }),
    enabled: hasInstitute,
  });

  const { data: supplierMappingsData } = useQuery({
    queryKey: ["dvdms_supplier_mappings", institute?.id, "default"],
    queryFn: () =>
      apis.supplierMappings.list(institute!.id, { is_default: true }),
    enabled: hasInstitute,
  });

  /**
   * The CARE organisation this facility's DVDMS orders are raised against. It
   * comes from the default supplier mapping, not from the picked store, so it
   * does not change when the main store changes.
   */
  const defaultSupplierName = supplierMappingsData?.results[0]?.supplier?.name;

  const { mutate: saveInstitute, isPending: isSaving } = useMutation({
    mutationFn: async (payload: DvdmsInstitutePayload) => {
      const row = form.getValues("mapping");
      const substores = form.getValues("substores");
      let savedInstitute;
      try {
        savedInstitute = institute
          ? await apis.institutes.update(facilityId, payload)
          : await apis.institutes.create(facilityId, payload);
      } catch (error: unknown) {
        throw new Error(
          getErrorMessage(error) || t("dvdms_institute_save_error"),
        );
      }

      if (showMappings) {
        try {
          if (removedStoreIds.length)
            await performSuperBatchRequest({
              requests: removedStoreIds.map((id) => ({
                reference_id: `store-${id}`,
                url: apis.storeMappings.path(facilityId, savedInstitute.id, id),
                method: HttpMethod.DELETE,
              })),
            });
          setRemovedStoreIds([]);

          if (row.store_mapping_id) {
            const updated = await apis.storeMappings.update(
              facilityId,
              savedInstitute.id,
              row.store_mapping_id,
              {
                store: row.location?.id,
                eaushadhi_store_id: row.eaushadhi_store_id,
                eaushadhi_store_name: row.eaushadhi_store_name,
                meta: storeMeta(row.eaushadhi_store_id),
              },
            );
            form.setValue("mapping.store_mapping_id", updated.id);
          } else if (row.location) {
            const created = await apis.storeMappings.create(
              facilityId,
              savedInstitute.id,
              {
                store: row.location.id,
                eaushadhi_store_id: row.eaushadhi_store_id,
                eaushadhi_store_name: row.eaushadhi_store_name,
                is_default: true,
                meta: storeMeta(row.eaushadhi_store_id),
              },
            );
            form.setValue("mapping.store_mapping_id", created.id);
          }

          // The plug creates the default supplier mapping, so just patching warehouse details
          const supplierMappingId =
            row.supplier_mapping_id ??
            (
              await apis.supplierMappings.list(savedInstitute.id, {
                is_default: true,
              })
            ).results[0]?.id;
          if (supplierMappingId) {
            // Changing the warehouse id replaces the row, so keep the id the PATCH returns.
            const updated = await apis.supplierMappings.update(
              savedInstitute.id,
              supplierMappingId,
              {
                eaushadhi_warehouse_id: row.eaushadhi_warehouse_id,
                eaushadhi_warehouse_name: row.eaushadhi_warehouse_name,
              },
            );
            form.setValue("mapping.supplier_mapping_id", updated.id);
          }

          for (const [index, substore] of substores.entries()) {
            const payload = {
              store: substore.location!.id,
              eaushadhi_store_id: substore.eaushadhi_store_id,
              eaushadhi_store_name: substore.eaushadhi_store_name,
              meta: storeMeta(substore.eaushadhi_store_id),
            };
            if (substore.store_mapping_id) {
              const updated = await apis.storeMappings.update(
                facilityId,
                savedInstitute.id,
                substore.store_mapping_id,
                payload,
              );
              form.setValue(`substores.${index}.store_mapping_id`, updated.id);
            } else {
              const created = await apis.storeMappings.create(
                facilityId,
                savedInstitute.id,
                { ...payload, is_default: false },
              );
              form.setValue(`substores.${index}.store_mapping_id`, created.id);
            }
          }
        } catch (error: unknown) {
          throw new Error(
            getErrorMessage(error) || t("dvdms_mapping_save_error"),
          );
        }
      }

      return savedInstitute;
    },
    onSuccess: async (savedInstitute) => {
      toast.success(t("dvdms_institute_save_success"));
      queryClient.setQueryData(["dvdms_institute", facilityId], savedInstitute);
      // Stores are looked up with the institute's IDs, so cached ones are stale.
      queryClient.invalidateQueries({ queryKey: ["dvdms_lookup_stores"] });
      await Promise.all([
        queryClient.resetQueries({
          queryKey: ["dvdms_store_mappings", facilityId, savedInstitute.id],
        }),
        queryClient.resetQueries({
          queryKey: ["dvdms_supplier_mappings", savedInstitute.id],
        }),
      ]);
      // What is on screen is now saved: mark it clean so the sheet can be
      // dismissed by an outside click again, and so the effects above refill
      // it from the fresh data.
      form.reset(form.getValues());
      setAreMappingsCleared(false);
      setAreIdsEdited(false);
      setRemovedStoreIds([]);
    },
  });

  const formSchema = useMemo(() => {
    const requiredIfInstitute = (value: unknown) => !showMappings || !!value;
    return z
      .object({
        eaushadhi_institute_id: z
          .string()
          .trim()
          .min(1, t("eaushadhi_institute_id_required")),
        eaushadhi_user_ref_id: z
          .string()
          .trim()
          .min(1, t("eaushadhi_user_ref_id_required")),
        eaushadhi_institute_name: z
          .string()
          .trim()
          .min(1, t("eaushadhi_institute_name_required")),
        mapping: z.object({
          eaushadhi_store_id: z
            .string()
            .refine(requiredIfInstitute, t("eaushadhi_store_required")),
          eaushadhi_store_name: z.custom<string>(),
          eaushadhi_warehouse_id: z.custom<string>(),
          eaushadhi_warehouse_name: z.custom<string>(),
          location: z.custom<LocationRead | null>(
            requiredIfInstitute,
            t("location_required"),
          ),
          store_mapping_id: z.custom<string | undefined>().optional(),
          supplier_mapping_id: z.custom<string | undefined>().optional(),
        }),
        substores: z.array(
          z.object({
            eaushadhi_store_id: z
              .string()
              .min(1, t("eaushadhi_store_required")),
            eaushadhi_store_name: z.custom<string>(),
            location: z.custom<LocationRead | null>(
              (value) => !!value,
              t("location_required"),
            ),
            store_mapping_id: z.custom<string | undefined>().optional(),
          }),
        ),
      })
      .superRefine((values, ctx) => {
        if (!showMappings) return;

        /**
         * The pickers already hide what is taken, but filtering cannot be the
         * whole guard: `uniq_eaushadhi_store_id` is global across institutes, so
         * a store mapped by another facility is invisible here, and an excluded
         * location that is also a parent folder stays listed for navigation.
         * Both land on the row that caused them, so `FormMessage` shows them.
         */
        const seenStoreIds = new Set<string>();
        const seenLocationIds = new Set<string>();

        const rows = [
          { ...values.mapping, path: ["mapping"] as const },
          ...values.substores.map((row, index) => ({
            ...row,
            path: ["substores", index] as const,
          })),
        ];

        for (const row of rows) {
          const storeId = row.eaushadhi_store_id;
          if (storeId) {
            if (seenStoreIds.has(storeId)) {
              ctx.addIssue({
                code: "custom",
                path: [...row.path, "eaushadhi_store_id"],
                message: t("dvdms_store_already_selected"),
              });
            } else {
              seenStoreIds.add(storeId);
            }
          }

          const locationId = row.location?.id;
          if (locationId) {
            if (seenLocationIds.has(locationId)) {
              ctx.addIssue({
                code: "custom",
                path: [...row.path, "location"],
                message: t("location_already_selected"),
              });
            } else {
              seenLocationIds.add(locationId);
            }
          }
        }
      });
  }, [t, showMappings]);

  const form = useForm<DvdmsFacilityConfig>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      eaushadhi_institute_id: "",
      eaushadhi_user_ref_id: "",
      eaushadhi_institute_name: "",
      mapping: EMPTY_MAPPING,
      substores: [],
    },
  });
  const isDirty = form.formState.isDirty;
  const {
    fields: substoreFields,
    append: appendSubstore,
    remove: removeSubstore,
    replace: replaceSubstores,
  } = useFieldArray({ control: form.control, name: "substores" });

  // Live values: the useFieldArray `fields` are stale for value edits.
  const watchedMapping = form.watch("mapping");
  const watchedSubstores = form.watch("substores");

  /**
   * A DVDMS store maps to exactly one location and a location to one store, so
   * anything already picked in this form is off the table for the other rows.
   *
   * Each picker keeps its OWN current value in its list: `EaushadhiStorePicker`
   * reads the trigger label back out of the options it was given, so a row that
   * excluded itself would render blank.
   */
  const pickedStoreIds = [
    watchedMapping?.eaushadhi_store_id,
    ...(watchedSubstores ?? []).map((row) => row?.eaushadhi_store_id),
  ].filter(Boolean) as string[];

  const pickedLocationIds = [
    watchedMapping?.location?.id,
    ...(watchedSubstores ?? []).map((row) => row?.location?.id),
  ].filter(Boolean) as string[];

  const savedStoreIds = [
    ...(defaultStoreMappingsData?.results ?? []),
    ...(substoreMappingsData?.results ?? []),
  ].map((mapping) => mapping.eaushadhi_store_id);

  const storeOptionsExcept = (ownStoreId: string | undefined) =>
    storeOptions.filter((option) => {
      const id = String(option.hstnumStoreId);
      if (id === ownStoreId) return true;
      if (pickedStoreIds.includes(id)) return false;
      return !option.is_mapped || savedStoreIds.includes(id);
    });

  const locationIdsExcept = (ownLocationId: string | undefined) =>
    pickedLocationIds.filter((id) => id !== ownLocationId);

  useEffect(() => {
    if (!institute || isDirty) return;
    form.reset({
      ...form.getValues(),
      eaushadhi_institute_id: institute.eaushadhi_institute_id,
      eaushadhi_user_ref_id: institute.eaushadhi_user_ref_id,
      eaushadhi_institute_name: institute.eaushadhi_institute_name,
    });
  }, [institute, isDirty]);

  /** What is saved on the server, shaped for the form. */
  const savedMappings = () => {
    const store = defaultStoreMappingsData?.results[0];
    const supplier = supplierMappingsData?.results[0];
    const mapping: DvdmsSupplierMapping =
      store || supplier
        ? {
            eaushadhi_store_id: store?.eaushadhi_store_id ?? "",
            eaushadhi_store_name: store?.eaushadhi_store_name ?? "",
            eaushadhi_warehouse_id: supplier?.eaushadhi_warehouse_id ?? "",
            eaushadhi_warehouse_name: supplier?.eaushadhi_warehouse_name ?? "",
            location: store?.store ?? null,
            store_mapping_id: store?.id,
            supplier_mapping_id: supplier?.id,
          }
        : EMPTY_MAPPING;
    return {
      mapping,
      substores: (substoreMappingsData?.results ?? []).map((s) => ({
        eaushadhi_store_id: s.eaushadhi_store_id,
        eaushadhi_store_name: s.eaushadhi_store_name,
        location: s.store,
        store_mapping_id: s.id,
      })),
    };
  };

  /**
   * Hydrate through `reset`, not `setValue`: `setValue` does not refresh the
   * field array the substore rows render from, so saved substores stayed
   * invisible until "Add Substore" rebuilt it. `reset` also rebases
   * `defaultValues`, which is what makes `isDirty` mean "the user changed
   * something".
   */
  useEffect(() => {
    if (!institute || isDirty) return;
    if (
      !defaultStoreMappingsData ||
      !substoreMappingsData ||
      !supplierMappingsData
    )
      return;
    form.reset({ ...form.getValues(), ...savedMappings() });
  }, [
    institute,
    isDirty,
    defaultStoreMappingsData,
    substoreMappingsData,
    supplierMappingsData,
  ]);

  const resetMapping = () => {
    form.setValue("mapping", EMPTY_MAPPING, { shouldDirty: true });
    replaceSubstores([]);
    setAreMappingsCleared(true);
  };

  const ID_FIELDS = [
    "eaushadhi_institute_id",
    "eaushadhi_user_ref_id",
  ] as const;
  const hasFieldChanged = (field: (typeof ID_FIELDS)[number]) =>
    !!institute && form.getValues(field).trim() !== institute[field];

  const warningTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(warningTimer.current), []);

  const isWarningRequired = () =>
    ID_FIELDS.some(hasFieldChanged) && !areMappingsCleared;

  const restoreMappings = () => {
    // Not a `reset`: this runs mid-edit, so it must put the mapping back
    // without discarding an unsaved institute name alongside it.
    const saved = savedMappings();
    form.setValue("mapping", saved.mapping);
    replaceSubstores(saved.substores);
    setAreMappingsCleared(false);
  };

  const onIdChange = (value: string, onChange: (value: string) => void) => {
    onChange(value);
    if (!institute) return;
    clearTimeout(warningTimer.current);
    setAreIdsEdited(ID_FIELDS.some(hasFieldChanged));
    if (areMappingsCleared && !ID_FIELDS.some(hasFieldChanged)) {
      restoreMappings();
    }
    setIsWarningPending(isWarningRequired());
    if (!isWarningRequired()) return;
    warningTimer.current = setTimeout(() => {
      if (isWarningRequired()) setIsIdChangeWarningOpen(true);
      else setIsWarningPending(false);
    }, ID_CHANGE_WARNING_DELAY_MS);
  };

  const confirmIdChange = () => {
    resetMapping();
    setIsIdChangeWarningOpen(false);
    setIsWarningPending(false);
  };

  const cancelIdChange = () => {
    if (institute)
      ID_FIELDS.forEach((field) => form.setValue(field, institute[field]));
    if (areMappingsCleared) restoreMappings();
    setAreIdsEdited(false);
    setIsIdChangeWarningOpen(false);
    setIsWarningPending(false);
  };

  const [isMappingWarningOpen, setIsMappingWarningOpen] = useState(false);

  const save = () => {
    const values = form.getValues();
    saveInstitute(
      {
        eaushadhi_institute_id: values.eaushadhi_institute_id,
        eaushadhi_user_ref_id: values.eaushadhi_user_ref_id,
        eaushadhi_institute_name: values.eaushadhi_institute_name,
      },
      showMappings ? { onSuccess: () => onOpenChange(false) } : undefined,
    );
  };

  /**
   * The warning is about changing a mapping that already exists, so it keys
   * off the saved store mapping alone: a facility being set up for the first
   * time has none. The default supplier mapping is not a usable signal — the
   * backend creates one with an empty warehouse the moment the institute is
   * created. The warehouse itself is derived from the picked store, so it can
   * never differ on its own either.
   */
  const isSavedMappingChanged = () => {
    const store = defaultStoreMappingsData?.results[0];
    if (!showMappings || !store) return false;
    const row = form.getValues("mapping");
    return (
      row.location?.id !== store.store?.id ||
      row.eaushadhi_store_id !== (store.eaushadhi_store_id ?? "")
    );
  };

  const submitForm = form.handleSubmit(() =>
    isSavedMappingChanged() ? setIsMappingWarningOpen(true) : save(),
  );

  const onSubmit = (e: SyntheticEvent) =>
    isWarningPending ? e.preventDefault() : submitForm(e);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        size="lg"
        dismissible={!isDirty}
        className="overflow-hidden"
        containerClassName="px-4 space-y-8"
      >
        <SheetHeader>
          <SheetTitle>{t("dvdms_configuration")}</SheetTitle>
          <SheetDescription>
            {t("manage_dvdms_config_for")} <strong>{facility?.name}</strong>.
          </SheetDescription>
        </SheetHeader>

        <Form {...form}>
          <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
            <SheetBody>
              <div>
                <h3 className="text-base font-semibold text-gray-900 mb-1">
                  {t("institute_details")}
                </h3>
                <p className="text-sm text-gray-500 mb-4">
                  {t("institute_details_subtitle")}
                </p>

                <div className="space-y-4">
                  <FormField
                    control={form.control}
                    name="eaushadhi_institute_id"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel aria-required>
                          {t("eaushadhi_institute_id")}
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder={t(
                              "eaushadhi_institute_id_placeholder",
                            )}
                            {...field}
                            onChange={(e) =>
                              onIdChange(e.target.value, field.onChange)
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="eaushadhi_user_ref_id"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel aria-required>
                          {t("eaushadhi_user_ref_id")}
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder={t("eaushadhi_user_ref_id_placeholder")}
                            {...field}
                            onChange={(e) =>
                              onIdChange(e.target.value, field.onChange)
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="eaushadhi_institute_name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel aria-required>
                          {t("eaushadhi_institute_name")}
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder={t(
                              "eaushadhi_institute_name_placeholder",
                            )}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              {showMappings && (
                <>
                  <hr className="border-gray-200" />

                  <div>
                    <h3 className="text-base font-semibold text-gray-900 mb-1">
                      {t("store_supplier_mapping")}{" "}
                      <span className="text-red-500">*</span>
                    </h3>
                    <p className="text-sm text-gray-500 mb-4">
                      {t("store_supplier_mapping_subtitle")}
                    </p>

                    <div className="relative border border-gray-200 rounded-lg p-3 pt-5">
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3 w-full">
                          <FormField
                            control={form.control}
                            name="mapping.eaushadhi_store_id"
                            render={({ field }) => (
                              <FormItem className="min-w-0">
                                <FormLabel
                                  aria-required
                                  className="text-xs font-medium text-gray-600"
                                >
                                  {t("main_store")}
                                </FormLabel>
                                <FormControl>
                                  <EaushadhiStorePicker
                                    storeOptions={storeOptionsExcept(
                                      field.value,
                                    )}
                                    value={field.value}
                                    onValueChange={(store) => {
                                      field.onChange(
                                        store
                                          ? String(store.hstnumStoreId)
                                          : "",
                                      );
                                      form.setValue(
                                        "mapping.eaushadhi_store_name",
                                        store?.hststrStoreName ?? "",
                                      );
                                      form.setValue(
                                        "mapping.eaushadhi_warehouse_id",
                                        store
                                          ? String(store.hstnumParentStoreId)
                                          : "",
                                      );
                                      form.setValue(
                                        "mapping.eaushadhi_warehouse_name",
                                        store?.hststrParentStoreName ?? "",
                                      );
                                    }}
                                    placeholder={t(
                                      "eaushadhi_store_placeholder",
                                    )}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="mapping.location"
                            render={({ field }) => (
                              <FormItem className="min-w-0">
                                <FormLabel
                                  aria-required
                                  className="text-xs font-medium text-gray-600"
                                >
                                  {t("location")}
                                </FormLabel>
                                <FormControl>
                                  <LocationPicker
                                    facilityId={facilityId}
                                    value={field.value}
                                    onValueChange={field.onChange}
                                    excludeIds={locationIdsExcept(
                                      field.value?.id,
                                    )}
                                    placeholder={t("location_placeholder")}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-3 w-full">
                          <FormField
                            control={form.control}
                            name="mapping.eaushadhi_warehouse_name"
                            render={({ field }) => {
                              // Both are set together from the picked store, so
                              // the code reads off the form rather than a watch.
                              const warehouseId = form.getValues(
                                "mapping.eaushadhi_warehouse_id",
                              );
                              return (
                                <FormItem className="min-w-0">
                                  <FormLabel className="text-xs font-medium text-gray-600">
                                    {t("eaushadhi_warehouse_name")}
                                  </FormLabel>
                                  {/* Name (code), as the store picker shows it. */}
                                  <p className="truncate text-sm text-gray-900">
                                    {field.value
                                      ? `${field.value}${warehouseId ? ` (${warehouseId})` : ""}`
                                      : "-"}
                                  </p>
                                </FormItem>
                              );
                            }}
                          />

                          {/* Not a FormField: the supplier is read-only here
                              and is not part of the form, and FormLabel needs
                              FormField context. */}
                          <div className="grid gap-2 min-w-0">
                            <Label className="text-xs font-medium text-gray-600">
                              {t("supplier")}
                            </Label>
                            <p className="truncate text-sm text-gray-900">
                              {defaultSupplierName || "-"}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {SHOW_SUBSTORES &&
                      substoreFields.map((substore, index) => (
                        <div
                          key={substore.id}
                          className="relative border border-gray-200 rounded-lg p-3 pt-5 mt-3"
                        >
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="absolute top-1 right-1 size-6"
                            aria-label={t("remove")}
                            disabled={isSaving}
                            onClick={() => {
                              const id = substore.store_mapping_id;
                              if (id) setRemovedStoreIds((ids) => [...ids, id]);
                              removeSubstore(index);
                            }}
                          >
                            <XIcon className="size-4" />
                          </Button>

                          <div className="grid grid-cols-2 gap-3 w-full">
                            <FormField
                              control={form.control}
                              name={`substores.${index}.eaushadhi_store_id`}
                              render={({ field }) => (
                                <FormItem className="min-w-0">
                                  <FormLabel
                                    aria-required
                                    className="text-xs font-medium text-gray-600"
                                  >
                                    {t("eaushadhi_store")}
                                  </FormLabel>
                                  <FormControl>
                                    <EaushadhiStorePicker
                                      storeOptions={storeOptionsExcept(
                                        field.value,
                                      )}
                                      value={field.value}
                                      onValueChange={(store) => {
                                        field.onChange(
                                          store
                                            ? String(store.hstnumStoreId)
                                            : "",
                                        );
                                        form.setValue(
                                          `substores.${index}.eaushadhi_store_name`,
                                          store?.hststrStoreName ?? "",
                                        );
                                      }}
                                      placeholder={t(
                                        "eaushadhi_store_placeholder",
                                      )}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name={`substores.${index}.location`}
                              render={({ field }) => (
                                <FormItem className="min-w-0">
                                  <FormLabel
                                    aria-required
                                    className="text-xs font-medium text-gray-600"
                                  >
                                    {t("location")}
                                  </FormLabel>
                                  <FormControl>
                                    <LocationPicker
                                      facilityId={facilityId}
                                      value={field.value}
                                      onValueChange={field.onChange}
                                      excludeIds={locationIdsExcept(
                                        field.value?.id,
                                      )}
                                      placeholder={t("location_placeholder")}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </div>
                        </div>
                      ))}

                    {SHOW_SUBSTORES && (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full mt-3"
                        onClick={() =>
                          appendSubstore({
                            eaushadhi_store_id: "",
                            eaushadhi_store_name: "",
                            location: null,
                          })
                        }
                      >
                        <PlusIcon className="size-4" />
                        {t("add_substore")}
                      </Button>
                    )}
                  </div>

                  <hr className="border-gray-200" />

                  <div>
                    <h3 className="text-base font-semibold text-gray-900 mb-1">
                      {t("product_mappings")}
                    </h3>
                    <p className="text-sm text-gray-500 mb-4">
                      {t("product_mappings_subtitle")}
                    </p>

                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      onClick={() =>
                        navigate(
                          `/facility/${facilityId}/settings/general/dvdms/product-mappings`,
                        )
                      }
                    >
                      {t("configure_product_mappings")}
                    </Button>
                  </div>
                </>
              )}
            </SheetBody>
            <SheetFooter>
              <SheetClose asChild>
                <Button type="button" variant="outline">
                  {t("cancel")}
                </Button>
              </SheetClose>
              <Button
                type="submit"
                variant="primary"
                disabled={isSaving || isWarningPending || !isDirty}
              >
                {isSaving && <Loader2Icon className="size-4 animate-spin" />}
                {showMappings ? t("save_and_close") : t("save")}
              </Button>
            </SheetFooter>
          </form>
        </Form>
        <Dialog
          open={isIdChangeWarningOpen}
          onOpenChange={(open) => !open && cancelIdChange()}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("dvdms_ids_change_title")}</DialogTitle>
              <DialogDescription>
                {t("dvdms_ids_change_description")}
              </DialogDescription>
            </DialogHeader>
            <ul className="list-disc pl-6 text-sm text-gray-600 space-y-1">
              <li>{t("dvdms_ids_change_store_mappings")}</li>
              <li>{t("dvdms_ids_change_product_mappings")}</li>
              <li>{t("dvdms_ids_change_lists")}</li>
              <li>{t("dvdms_ids_change_orders")}</li>
              <li>{t("dvdms_ids_change_new_orders")}</li>
            </ul>
            <DialogFooter>
              <Button variant="outline" onClick={cancelIdChange}>
                {t("cancel")}
              </Button>
              <Button
                variant="primary"
                disabled={isSaving}
                onClick={confirmIdChange}
              >
                {t("confirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog
          open={isMappingWarningOpen}
          onOpenChange={setIsMappingWarningOpen}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("dvdms_mapping_change_title")}</DialogTitle>
              <DialogDescription>
                {t("dvdms_mapping_change_description")}
              </DialogDescription>
            </DialogHeader>
            <ul className="list-disc pl-6 text-sm text-gray-600 space-y-1">
              <li>{t("dvdms_mapping_change_orders")}</li>
              <li>{t("dvdms_mapping_change_new_orders")}</li>
            </ul>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setIsMappingWarningOpen(false)}
              >
                {t("cancel")}
              </Button>
              <Button
                variant="primary"
                disabled={isSaving}
                onClick={() => {
                  setIsMappingWarningOpen(false);
                  save();
                }}
              >
                {t("confirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  );
};

export default DvdmsConfigureSheet;
