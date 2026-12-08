import { DvdmsLookupStore } from "@/types/dvdmsLookup";
import { LocationRead } from "@/types/location";
import { DvdmsInstituteUser } from "@/types/dvdmsInstitute";

export interface DvdmsStoreMapping {
  id: string;
  institute_id: string;
  eaushadhi_store_id: string;
  eaushadhi_store_name: string;
  is_default: boolean;
  store: Pick<LocationRead, "id" | "name" | "form"> | null;
  meta: DvdmsStoreMeta | null;
}

export type DvdmsStoreMeta = Pick<
  DvdmsLookupStore,
  | "sststrTypeName"
  | "hstnumParentStoreId"
  | "hststrParentStoreName"
  | "parentTypeName"
>;

export type DvdmsStoreMappingPayload = {
  store: string;
  eaushadhi_store_id: string;
  eaushadhi_store_name: string;
  is_default: boolean;
  meta?: DvdmsStoreMeta;
};

export type DvdmsStoreMappingUpdatePayload = {
  store?: string;
  eaushadhi_store_id?: string;
  eaushadhi_store_name?: string;
  is_default?: boolean;
  meta?: DvdmsStoreMeta;
};

export interface DvdmsInstituteStoreRef {
  id: string;
  name: string;
  form: string;
}

export interface DvdmsInstituteStore {
  id: string;
  store: DvdmsInstituteStoreRef;
  eaushadhi_store_id: string;
  eaushadhi_store_name: string;
  is_default: boolean;
  institute_id?: string;
  created_by?: DvdmsInstituteUser | null;
  updated_by?: DvdmsInstituteUser | null;
  created_date: string;
  modified_date?: string;
}

export interface DvdmsInstituteStorePayload {
  store: string;
  eaushadhi_store_id: string;
  eaushadhi_store_name: string;
  is_default: boolean;
}
