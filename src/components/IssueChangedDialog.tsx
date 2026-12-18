import { FC, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { I18N_NAMESPACE } from "@/lib/constants";

/** When DVDMS changed the issue: always before the delivery is marked as completed. */
export type IssueChangedStage = "before_completion";

const STAGE_MESSAGES: Record<
  IssueChangedStage,
  { description: string; points: string[] }
> = {
  before_completion: {
    description: "dvdms_issue_changed_before_completion_description",
    points: [
      "dvdms_issue_changed_before_completion_discarded",
      "dvdms_issue_changed_before_completion_reenter",
      "dvdms_issue_changed_before_completion_no_stock",
    ],
  },
};

interface IssueChangedDialogProps {
  stage: IssueChangedStage | null;
  onClose: () => void;
}

/**
 * Tells the user DVDMS changed the issue and what to do next, per stage.
 *
 * @param stage - Which step the change was detected at; `null` keeps the dialog closed.
 * @param onClose - Called when the user dismisses the dialog.
 *
 * @example
 * <IssueChangedDialog stage={issueChangedStage} onClose={() => setIssueChangedStage(null)} />
 */
const IssueChangedDialog: FC<IssueChangedDialogProps> = ({
  stage,
  onClose,
}) => {
  const { t } = useTranslation(I18N_NAMESPACE);
  // Keep the last stage so the text doesn't change while the dialog fades out.
  const lastStage = useRef<IssueChangedStage>("before_completion");
  if (stage) lastStage.current = stage;
  const messages = STAGE_MESSAGES[lastStage.current];
  return (
    <Dialog open={stage !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("dvdms_issue_changed_title")}</DialogTitle>
          <DialogDescription>{t(messages.description)}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc pl-6 text-sm text-gray-600 space-y-1">
          {messages.points.map((point) => (
            <li key={point}>{t(point)}</li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="primary" onClick={onClose}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default IssueChangedDialog;
