import { DvdmsInstituteUser } from "@/types/dvdmsInstitute";
import { ProductKnowledge } from "@/types/productKnowledge";

export interface DvdmsProductMappingDrugDetails {
  id: string;
  name: string;
  brand_id: string;
  group_id: string;
  sub_group_id: string;
  unit_id: string;
  drug_category: string;
}

export interface DvdmsProductMapping {
  id: string;
  institute_id: string;
  eaushadhi_drug_details: DvdmsProductMappingDrugDetails;
  product_knowledge: ProductKnowledge | null;
  mapping_type: string | null;
  archived?: boolean;
  archived_reason?: string | null;
  usage_count: number | null;
  last_used_date: string | null;
  created_by: DvdmsInstituteUser | null;
  updated_by: DvdmsInstituteUser | null;
  created_date: string;
  modified_date: string;
}

export type DvdmsProductMappingCreatePayload = {
  eaushadhi_drug_id: string;
  product_knowledge_id: string;
  mapping_type?: string;
};

export type DvdmsProductMappingUpdatePayload = Partial<
  Omit<DvdmsProductMappingCreatePayload, "mapping_type">
>;

export interface RecordOrderProductMapping {
  supply_request: { id: string };
  product_mapping: DvdmsProductMapping | null;
}
