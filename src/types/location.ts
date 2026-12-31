import {
  Bed,
  Building,
  Building2,
  Car,
  DoorOpen,
  Eye,
  Home,
  Hospital,
  LucideIcon,
  Map,
} from "lucide-react";

export type LocationForm =
  | "si"
  | "bu"
  | "wi"
  | "wa"
  | "lvl"
  | "co"
  | "ro"
  | "bd"
  | "ve"
  | "ho"
  | "ca"
  | "rd"
  | "area"
  | "jdn"
  | "vi";

export type InventoryUsage =
  | "store"
  | "supplier"
  | "consumption"
  | "adjustment"
  | "none";

export interface LocationRead {
  id: string;
  name: string;
  form: LocationForm;
  inventory_usage?: InventoryUsage;
  has_children?: boolean;
  parent?: LocationRead | null;
}

/**
 * Ward, room and house are three different things; rendering all three as a
 * house icon made every row in the location picker look alike. `Home` is kept
 * for the one form it actually describes. `wa` matches care_fe; `ro` is a
 * deliberate deviation from core, which also uses `Home` there.
 */
export const LocationTypeIcons = {
  bd: Bed, // bed
  wa: Hospital, // ward
  lvl: Building2, // level/floor
  bu: Building, // building
  si: Map, // site
  wi: Building2, // wing
  co: Building2, // corridor
  ro: DoorOpen, // room
  ve: Car, // vehicle
  ho: Home, // house
  ca: Car, // carpark
  rd: Car, // road
  area: Map, // area
  jdn: Map, // garden
  vi: Eye, // virtual
} as const satisfies Record<LocationForm, LucideIcon>;
