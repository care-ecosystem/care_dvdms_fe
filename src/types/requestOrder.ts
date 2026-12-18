import { TagConfig } from "@/types/tagConfig";
import { getRequestOrderDefaults } from "@/utils/pluginConfig";

export interface RequestOrderOrganization {
  id: string;
  name: string;
}

export interface RequestOrderUser {
  id: string;
  first_name: string;
  last_name: string;
  username: string;
  email?: string;
}

export interface RequestOrder {
  id: string;
  status: string;
  name: string;
  note: string | null;
  intent: string;
  category: string;
  priority: string;
  reason: string;
  destination: RequestOrderOrganization;
  supplier: RequestOrderOrganization | null;
  origin: RequestOrderOrganization | null;
  tags: TagConfig[];
  created_by: RequestOrderUser | null;
  created_date: string;
}

export type RequestOrderCreatePayload = {
  name: string;
  note?: string;
  intent: string;
  category: string;
  priority: string;
  reason: string;
  supplier?: string;
  origin?: string;
  destination: string;
  status: string;
  tags?: { tag: string }[];
};

/**
 * Field defaults come from plugin meta (see utils/pluginConfig). Supplier comes
 * from the institute mapping, destination is the DVDMS store location in the
 * URL, and status must stay draft for the send flow.
 */
export const buildDvdmsRequestOrder = (
  supplier: string,
  destination: string,
): RequestOrderCreatePayload => ({
  ...getRequestOrderDefaults(),
  supplier,
  destination,
  status: "draft",
});

export type RequestOrderBadgeVariant =
  "secondary" | "yellow" | "green" | "destructive" | "indigo" | "blue";

export const REQUEST_ORDER_STATUS_VARIANTS: Record<
  string,
  RequestOrderBadgeVariant
> = {
  draft: "secondary",
  pending: "yellow",
  in_progress: "blue",
  approved: "blue",
  completed: "green",
  rejected: "destructive",
  entered_in_error: "destructive",
  abandoned: "destructive",
  failed: "destructive",
  created: "yellow",
  submitted: "blue",
};

export const REQUEST_ORDER_PRIORITY_VARIANTS: Record<
  string,
  RequestOrderBadgeVariant
> = {
  stat: "secondary",
  urgent: "yellow",
  asap: "destructive",
  routine: "indigo",
};
