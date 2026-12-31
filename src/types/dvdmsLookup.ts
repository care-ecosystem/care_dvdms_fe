export interface DvdmsLookupStore {
  hstnumStoreId: number;
  hststrStoreName: string;
  sststrTypeName: string;
  gnumSeatid: number;
  hststrLocation: string;
  sstnumDwhTypeId: number;
  hstnumParentStoreId: number;
  hststrParentStoreName: string;
  parentTypeName: string;
  is_mapped?: boolean;
}

export interface DvdmsLookupGroup {
  gnumHospitalCode: number;
  hstnumGroupId: number;
  hststrGroupName: string;
  gstrRemarks: string;
  gdtEffectiveFrm: string;
  gdtEntryDate: string;
  gnumSeatid: number;
  gnumIsvalid: number;
  sstnumItemCatNo: number;
}

export interface DvdmsLookupSubgroup {
  gnumHospitalCode: number;
  hstnumSubgroupId: number;
  hstnumGroupId: number;
  hststrSubgroupName: string;
  gdtEffectiveFrm: string;
  gstrRemarks: string;
  gdtEntryDate: string;
  gnumSeatid: number;
  gnumIsvalid: number;
}

/**
 * An inventory unit from DVDMS master data (`lookup/units/`). A mapped drug's
 * `unit_id` points at one of these: the name is what the unit is called, and
 * `gnumBaseUnitvalue` is how many base units one of them holds — the pack size.
 */
export interface DvdmsLookupUnit {
  gnumUnitId: number;
  gstrUnitName: string;
  gnumModuleId?: number;
  gnumBaseunitId?: number;
  gnumUnitLevel?: number;
  gnumDecimalAllowed?: number;
  gnumBaseUnitvalue?: number;
  gnumHospitalCode?: number;
  gnumSeatid?: number;
  gnumIsvalid?: number;
}

export interface DvdmsLookupDrug {
  hstnum_item_id: number;
  gnum_hospital_code: number;
  hstnum_group_id: number;
  hstnum_subgroup_id: number;
  sstnum_item_cat_no: string;
  hststr_item_name: string;
  hstnum_batchno_req: number;
  hstnum_expirydate_req: number;
  gnum_inventory_unitid: number;
  gdt_effective_frm: string;
  gnum_lstmod_seatid: number;
  gdt_entry_date: string;
  gnum_seatid: number;
  gnum_isvalid: number;
  hststr_cpa_code: string;
  hstnum_itembrand_id: number;
}
