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

/** Whether DVDMS changed the issue before or after the delivery was marked as completed. */
export type IssueChangedStage = "before_completion" | "after_completion";

const STAGE_MESSAGES: Record<
  IssueChangedStage,
  { description: string; points: string[] }
> = {
  before_completion: {
    description: "dvdms_issue_changed_before_completion_description",
    points: [
      "dvdms_issue_changed_before_completion_discarded",
      "dvdms_issue_changed_before_completion_no_stock",
      "dvdms_issue_changed_before_completion_reenter",
    ],
  },
  after_completion: {
    description: "dvdms_issue_changed_after_completion_description",
    points: [
      "dvdms_issue_changed_after_completion_nothing_changed",
      "dvdms_issue_changed_after_completion_ack_may_fail",
      "dvdms_issue_changed_after_completion_contact_support",
    ],
  },
};

interface IssueChangedDialogProps {
  stage: IssueChangedStage | null;
  onClose: () => void;
}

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
