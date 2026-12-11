import { DvdmsInstituteUser } from "@/types/dvdmsInstitute";
import { Organization } from "@/types/organization";

export interface DvdmsSupplierOrgMapping {
  id: string;
  institute_id: string;
  eaushadhi_warehouse_id: string;
  eaushadhi_warehouse_name: string;
  is_default: boolean;
  supplier: Pick<Organization, "id" | "name"> | null;
}

export type DvdmsSupplierOrgMappingPayload = {
  supplier: string;
  eaushadhi_warehouse_id: string;
  eaushadhi_warehouse_name: string;
  is_default: boolean;
};

export type DvdmsSupplierOrgMappingUpdatePayload = {
  supplier?: string;
  eaushadhi_warehouse_id?: string;
  eaushadhi_warehouse_name?: string;
  is_default?: boolean;
};

export interface DvdmsInstituteSupplierOrg {
  id: string;
  name: string;
  org_type: string;
}

export interface DvdmsInstituteSupplier {
  id: string;
  institute_id: string;
  supplier_id: string;
  eaushadhi_warehouse_id: string;
  eaushadhi_warehouse_name: string;
  is_default: boolean;
  supplier: DvdmsInstituteSupplierOrg;
  created_by: DvdmsInstituteUser | null;
  updated_by: DvdmsInstituteUser | null;
  created_date: string;
  modified_date: string;
}
