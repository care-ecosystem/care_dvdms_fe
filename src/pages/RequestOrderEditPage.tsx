import { useNavigate, useGoBack } from "@/lib/navigation";
import { FC, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2Icon, X } from "lucide-react";
import { toast } from "sonner";

import { apis } from "@/apis";
import { I18N_NAMESPACE, LIST_FETCH_LIMIT } from "@/lib/constants";
import { dvdmsRecordPath } from "@/lib/paths";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import BackButton from "@/components/BackButton";
import { Skeleton } from "@/components/ui/skeleton";
import { ShortcutBadge } from "@/components/keyboardShortcutComponents";
import {
  ShortcutProvider,
  useShortcutSubContext,
} from "@/context/ShortcutContext";
import { REQUEST_ORDER_STATUS_VARIANTS } from "@/types/requestOrder";

type RequestOrderEditPageProps = {
  facilityId: string;
  locationId: string;
  requestOrderId: string;
  recordOrderId: string;
};

const RequestOrderEditPage: FC<RequestOrderEditPageProps> = (props) => (
  <ShortcutProvider>
    <RequestOrderEditPageContent {...props} />
  </ShortcutProvider>
);

const RequestOrderEditPageContent: FC<RequestOrderEditPageProps> = ({
  facilityId,
  locationId,
  requestOrderId,
  recordOrderId,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const goBack = useGoBack();
  const navigate = useNavigate();
  useShortcutSubContext("facility:inventory");
  const queryClient = useQueryClient();

  const returnPath = dvdmsRecordPath(
    facilityId,
    locationId,
    requestOrderId,
    recordOrderId,
  );

  const { data: linkedOrder, isLoading: isLoadingLinkedOrder } = useQuery({
    queryKey: ["dvdms_request_order", facilityId, requestOrderId],
    queryFn: () => apis.requestOrders.retrieve(facilityId, requestOrderId),
  });

  const { data: institute, isLoading: isLoadingInstitute } = useQuery({
    queryKey: ["dvdms_institute", facilityId],
    queryFn: () => apis.institutes.get(facilityId),
  });

  const { data: recordOrdersResponse, isLoading: isLoadingRecordOrder } =
    useQuery({
      queryKey: [
        "dvdms_record_order_for_request",
        institute?.id,
        requestOrderId,
      ],
      queryFn: () =>
        apis.recordOrders.list(institute!.id, {
          order: requestOrderId,
          limit: LIST_FETCH_LIMIT,
        }),
      enabled: !!institute?.id,
    });
  const recordOrder = recordOrdersResponse?.results.find(
    (item) => item.id === recordOrderId,
  );

  const formSchema = useMemo(
    () => z.object({ name: z.string().trim().min(1, t("name_required")) }),
    [t],
  );

  const form = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "" },
  });

  useEffect(() => {
    if (recordOrder) form.reset({ name: recordOrder.name });
  }, [recordOrder, form]);

  const { mutate: updateRecordOrder, isPending: isUpdating } = useMutation({
    mutationFn: (name: string) =>
      apis.recordOrders.update(institute!.id, recordOrderId, { name }),
    onSuccess: () => {
      toast.success(t("record_order_updated_successfully"));
      queryClient.invalidateQueries({ queryKey: ["dvdms_record_orders"] });
      queryClient.invalidateQueries({
        queryKey: ["dvdms_record_order_status", institute?.id, requestOrderId],
      });
      navigate(returnPath, { replace: true });
    },
    onError: () => toast.error(t("failed_to_update_record_order")),
  });

  const onSubmit = form.handleSubmit(({ name }) => updateRecordOrder(name));

  const isLoading =
    isLoadingLinkedOrder || isLoadingInstitute || isLoadingRecordOrder;

  if (isLoading) {
    return (
      <div className="py-4 min-w-0">
        <div className="container mx-auto max-w-3xl space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="py-4 min-w-0">
      <div className="container mx-auto max-w-5xl">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            {t("edit_order")}
            <Badge
              variant={
                REQUEST_ORDER_STATUS_VARIANTS[recordOrder?.status ?? "draft"] ??
                "secondary"
              }
            >
              {t(recordOrder?.status ?? "draft")}
            </Badge>
          </h1>
          <BackButton variant="outline" size="icon" fallback={returnPath}>
            <X className="size-5" />
            <span className="sr-only">{t("close")}</span>
          </BackButton>
        </div>
        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-6">
            <input type="submit" hidden />
            <Card className="p-0 bg-white">
              <CardContent className="space-y-4 p-4 rounded-md">
                <div className="space-y-4 border border-gray-100 rounded-md p-4 bg-gray-50">
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("name")}</FormLabel>
                        <FormControl>
                          <Input
                            className="h-9"
                            placeholder={t("name")}
                            {...field}
                            autoFocus
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="grid sm:grid-cols-2 gap-4 items-start">
                    <FormItem>
                      <FormLabel>{t("order")}</FormLabel>
                      <FormControl>
                        <Input
                          className="h-9"
                          value={linkedOrder?.name ?? ""}
                          readOnly
                          disabled
                        />
                      </FormControl>
                    </FormItem>

                    <FormItem>
                      <FormLabel>{t("supplier")}</FormLabel>
                      <FormControl>
                        <Input
                          className="h-9"
                          value={linkedOrder?.supplier?.name ?? ""}
                          readOnly
                          disabled
                        />
                      </FormControl>
                    </FormItem>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4 items-start">
                    <FormItem>
                      <FormLabel>{t("store_name")}</FormLabel>
                      <FormControl>
                        <Input
                          className="h-9"
                          value={
                            recordOrder?.institute_store.eaushadhi_store_name ??
                            ""
                          }
                          readOnly
                          disabled
                        />
                      </FormControl>
                    </FormItem>

                    <FormItem>
                      <FormLabel>{t("warehouse")}</FormLabel>
                      <FormControl>
                        <Input
                          className="h-9"
                          value={
                            recordOrder?.institute_supplier
                              .eaushadhi_warehouse_name ?? ""
                          }
                          readOnly
                          disabled
                        />
                      </FormControl>
                    </FormItem>
                  </div>
                </div>

                <Separator className="my-2" />

                <div className="flex justify-end space-x-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => goBack(returnPath)}
                  >
                    {t("cancel")}
                    <ShortcutBadge actionId="cancel-action" />
                  </Button>
                  <Button type="submit" disabled={isUpdating}>
                    {isUpdating && (
                      <Loader2Icon className="size-4 animate-spin" />
                    )}
                    {isUpdating ? t("saving") : t("save")}
                    <ShortcutBadge actionId="enter-action" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>
        </Form>
      </div>
    </div>
  );
};

export default RequestOrderEditPage;
