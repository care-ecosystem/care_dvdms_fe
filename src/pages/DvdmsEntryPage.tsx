import { useNavigate } from "@/lib/navigation";
import { FC, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { I18N_NAMESPACE } from "@/lib/constants";
import { dvdmsBasePath } from "@/lib/paths";
import DvdmsNotConfigured from "@/components/DvdmsNotConfigured";
import { Skeleton } from "@/components/ui/skeleton";
import useDvdmsLocation from "@/hooks/useDvdmsLocation";

type DvdmsEntryPageProps = {
  facilityId: string;
};

const DvdmsEntryPage: FC<DvdmsEntryPageProps> = ({ facilityId }) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const navigate = useNavigate();
  const { institute, locationId, isLoading } = useDvdmsLocation(facilityId);

  useEffect(() => {
    if (!locationId) return;
    navigate(dvdmsBasePath(facilityId, locationId), { replace: true });
  }, [facilityId, locationId]);

  if (isLoading || locationId) {
    return (
      <div className="py-4 space-y-4 min-w-0">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="py-4 space-y-4 min-w-0">
      <h1 className="text-xl font-semibold text-gray-900">
        {t("dvdms_external_supply")}
      </h1>
      <DvdmsNotConfigured hasInstitute={!!institute} />
    </div>
  );
};

export default DvdmsEntryPage;
