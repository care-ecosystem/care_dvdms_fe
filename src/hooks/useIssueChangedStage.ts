import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { IssueChangedStage } from "@/components/IssueChangedDialog";
import { DvdmsErrorCode, DvdmsSyncError } from "@/types/recordOrder";

/**
 * Opens the issue changed dialog when the page loads with the warning set. It
 * stays open until dismissed and does not reopen on refetches of the same
 * change. A new `failed_at` opens it again; a reload shows it again.
 *
 * `isReady` must be true only when the queries supplying `error` are not
 * fetching. Cached data can still hold a warning the backend has since
 * cleared, so the popup only opens from fresh data. Once open, it stays open
 * until dismissed whatever `isReady` does later.
 */
export default function useIssueChangedStage(
  error: DvdmsSyncError | undefined,
  isReady: boolean,
) {
  const queryClient = useQueryClient();
  const shownKeys = useRef<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const changeKey =
    isReady && error?.code === DvdmsErrorCode.issueChanged
      ? (error.failed_at ?? "")
      : null;

  useEffect(() => {
    if (changeKey === null || shownKeys.current.has(changeKey)) return;
    shownKeys.current.add(changeKey);
    setOpen(true);
    // The popup comes from the record list query; item lists are separate
    // queries and may still hold pre-change data, so refetch them once here.
    for (const key of [
      "dvdms_record_inward_detail",
      "dvdms_record_deliveries",
      "dvdms_record_delivery_detail",
    ]) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  }, [changeKey, queryClient]);

  const stage: IssueChangedStage | null = open ? "before_completion" : null;
  return { stage, dismiss: () => setOpen(false) };
}
