import { FC } from "react";
import { useTranslation } from "react-i18next";
import { MoreVertical, Repeat } from "lucide-react";

import { I18N_NAMESPACE } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Row-actions dropdown with a single "Repeat order" item.
 *
 * @param onRepeat - Called when the user picks "Repeat order".
 *
 * @example
 * <RepeatOrderMenu onRepeat={() => setOrderToRepeat(order)} />
 */
const RepeatOrderMenu: FC<{ onRepeat: () => void }> = ({ onRepeat }) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  return (
    <div className="care-dvdms-container inline-block">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="shadow-sm"
            aria-label={t("more_actions")}
          >
            <MoreVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="care-dvdms-container">
          <DropdownMenuItem asChild className="text-primary-900">
            <Button
              variant="ghost"
              onClick={onRepeat}
              className="w-full flex flex-row justify-stretch items-center"
            >
              <Repeat />
              {t("repeat_order")}
            </Button>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export default RepeatOrderMenu;
