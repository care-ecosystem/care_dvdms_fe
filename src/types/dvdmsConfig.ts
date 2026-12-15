import { LocationRead } from "@/types/location";

export interface DvdmsSupplierMapping {
  eaushadhi_store_id: string;
  eaushadhi_store_name: string;
  eaushadhi_warehouse_id: string;
  eaushadhi_warehouse_name: string;
  location: LocationRead | null;
  supplier_id: string;
  store_mapping_id?: string;
  supplier_mapping_id?: string;
}

export interface DvdmsSubstoreMapping {
  eaushadhi_store_id: string;
  eaushadhi_store_name: string;
  location: LocationRead | null;
  store_mapping_id?: string;
}

export interface DvdmsFacilityConfig {
  eaushadhi_institute_id: string;
  eaushadhi_user_ref_id: string;
  eaushadhi_institute_name: string;
  mapping: DvdmsSupplierMapping;
  substores: DvdmsSubstoreMapping[];
}
