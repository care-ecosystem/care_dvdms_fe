/** Data contract with typst/care.typ; optional values are `null`, never omitted. */
export interface PrintImage {
  path: string;
  max_height: number | null;
}

export interface PrintLayout {
  title: string;
  page: {
    paper: "a4" | "a5" | "us-letter" | "us-legal";
    flipped: boolean;
    margin: { top: number; right: number; bottom: number; left: number };
  };
  header: {
    hidden: boolean;
    image: PrintImage | null;
    logo: {
      path: string;
      width: number | null;
      height: number | null;
      alignment: "left" | "center" | "right";
    } | null;
    facility: { name: string; address: string | null; phone: string | null };
  };
  footer_image: PrintImage | null;
  watermark: null;
  status_watermark: null;
  labels: { page_x_of_y: string };
}

export interface DetailRow {
  label: string;
  value: string | null;
}

/** The `details-table` template's content. */
export interface DetailsTableContent {
  heading: string;
  patient: null;
  patient_label: string;
  details: { left: DetailRow[]; right: DetailRow[] };
  title: string | null;
  note: string | null;
  table_title: string | null;
  table: { header: string[]; rows: string[][]; widths?: (number | null)[] };
  footer: { left: string; right: string };
}
