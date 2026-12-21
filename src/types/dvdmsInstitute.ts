export interface DvdmsInstitute {
  id: string;
  facility_id: string;
  eaushadhi_institute_id: string;
  eaushadhi_user_ref_id: string;
  eaushadhi_institute_name: string;
  schema_version: string;
}

export type DvdmsInstitutePayload = Pick<
  DvdmsInstitute,
  | "eaushadhi_institute_id"
  | "eaushadhi_user_ref_id"
  | "eaushadhi_institute_name"
>;

export interface DvdmsInstituteUser {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
}
