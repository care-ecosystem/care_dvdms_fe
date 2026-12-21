import { FC, lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsIcon } from "lucide-react";

import { I18N_NAMESPACE } from "@/lib/constants";

const DvdmsConfigureSheet = lazy(
  () => import("@/components/DvdmsConfigureSheet"),
);

type Facility = {
  id: string;
  name: string;
};

type FacilityHomeActionsProps = {
  facility: Facility;
  className?: string;
};

const FacilityHomeActions: FC<FacilityHomeActionsProps> = ({ facility }) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  const [isConfigOpen, setIsConfigOpen] = useState(false);

  if (!facility) {
    return null;
  }

  return (
    <div className="care-dvdms-container">
      <button
        type="button"
        onClick={() => setIsConfigOpen(true)}
        className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none hover:bg-gray-100 hover:text-gray-900 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
      >
        <SettingsIcon className="size-4 text-gray-500" />
        {t("configure_dvdms")}
      </button>
      {isConfigOpen && (
        <div
          className="contents"
          onKeyDown={(e) => {
            if (e.key !== "Escape" && e.key !== "Tab") e.stopPropagation();
          }}
        >
          <Suspense fallback={null}>
            <DvdmsConfigureSheet
              facilityId={facility.id}
              open={isConfigOpen}
              onOpenChange={setIsConfigOpen}
            />
          </Suspense>
        </div>
      )}
    </div>
  );
};

export default FacilityHomeActions;
