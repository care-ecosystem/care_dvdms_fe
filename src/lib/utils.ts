import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

import { LIST_FETCH_LIMIT } from "@/lib/constants";
import { ProductKnowledge } from "@/types/productKnowledge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getProgressPercent(progress: {
  done: number;
  total: number;
}): number {
  if (progress.total <= 0) return 0;
  return Math.min(100, Math.round((progress.done / progress.total) * 100));
}

export function getProductKnowledgeSlugValue(
  productKnowledge: Pick<ProductKnowledge, "slug" | "slug_config">,
): string {
  return productKnowledge.slug_config?.slug_value ?? productKnowledge.slug;
}

export function hasExplicitSlugScope(slug: string): boolean {
  return slug.startsWith("f-") || slug.startsWith("i-");
}

export function toFacilityScopedSlug(facilityId: string, slug: string): string {
  return `f-${facilityId}-${slug}`;
}

export function toInstanceScopedSlug(slug: string): string {
  return `i-${slug}`;
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  const date = dateOnly
    ? new Date(
        Number(dateOnly[1]),
        Number(dateOnly[2]) - 1,
        Number(dateOnly[3]),
      )
    : new Date(dateStr);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${date.getFullYear()}`;
}

export function formatUserName(
  user:
    | { first_name: string; last_name: string; username: string }
    | null
    | undefined,
): string {
  if (!user) return "—";
  return `${user.first_name} ${user.last_name}`.trim() || user.username;
}

/** Trims an ISO date or datetime down to the `yyyy-mm-dd` a date input expects. */
export function toDateInputValue(value: string | null | undefined): string {
  return value?.slice(0, 10) ?? "";
}

/** CARE returns date-only values as UTC datetimes; slicing would land a day early. */
export function toLocalDateInputValue(
  value: string | null | undefined,
): string {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toQuantity(value: string | number | undefined): number {
  return Math.max(0, Math.round(Number(value) || 0));
}

export function formatQuantity(quantity: string | number): string {
  const value = Number(quantity);
  return Number.isFinite(value) ? value.toFixed(2) : String(quantity);
}

export function parseLookupId(
  value: string | number | null | undefined,
): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function formatLookupId(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) return "—";
  const text = String(value).trim();
  if (!text || text === "null" || text === "undefined") return "—";
  return text;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadProductMappingTemplate(): void {
  const headers = [
    "DVDMS Drug ID",
    "DVDMS Drug Name",
    "Product Knowledge Name",
    "Product Knowledge Slug",
  ];
  const sampleData = [
    [
      "6.6.19",
      "Cefotaxime Injection IP 1gm 1x1Vial",
      "Cefotaxime 1gm Injection",
      "cefotaxime-1gm-injection",
    ],
    [
      "D00045",
      "Ibuprofen Oral Suspension IP 100mg/5ml 1x60ml bottle",
      "Ibuprofen 100mg/5ml Suspension",
      "ibuprofen-suspension",
    ],
    [
      "D00046",
      "Aceclofenac Tablet 100 mg 1x1",
      "Aceclofenac 100mg Tablet",
      "aceclofenac-100mg",
    ],
    [
      "10000409",
      "Fentanyl 100 Mcg/2ml(100 Mcg/2Ml)",
      "Fentanyl 100mcg/2ml Injection",
      "fentanyl-100mcg2ml-inject",
    ],
  ];

  const rows = [
    headers.map((h) => `"${h}"`).join(","),
    ...sampleData.map((row) => row.map((cell) => `"${cell}"`).join(",")),
  ];
  downloadCsv("product_mapping_template.csv", rows.join("\n"));
}

export type ProductMappingReportStatus = "SUCCESS" | "FAILED" | "SKIPPED";

export type ProductMappingReportRow = {
  rowNum?: number;
  drugId: string;
  drugName: string;
  pkName: string;
  pkSlug: string;
  status: ProductMappingReportStatus;
  message?: string;
};

function buildProductMappingReportCsv(
  rows: ProductMappingReportRow[],
  statusLabels: Record<ProductMappingReportStatus, string>,
): string {
  const headers = [
    "DVDMS Drug ID",
    "DVDMS Drug Name",
    "Product Knowledge Name",
    "Product Knowledge Slug",
    "Status",
    "Reason",
  ];
  const csvRows = [
    headers.map((h) => `"${h}"`).join(","),
    ...rows.map((row) =>
      [
        row.drugId,
        row.drugName,
        row.pkName,
        row.pkSlug,
        statusLabels[row.status],
        row.message ?? "",
      ]
        .map((cell) => `"${cell.replace(/"/g, '""')}"`)
        .join(","),
    ),
  ];
  return "\uFEFF" + csvRows.join("\n");
}

export function downloadProductMappingUploadReport(
  rows: ProductMappingReportRow[],
): void {
  downloadCsv(
    "product_mapping_upload_report.csv",
    buildProductMappingReportCsv(rows, {
      SUCCESS: "SUCCESS",
      FAILED: "FAILED",
      SKIPPED: "SKIPPED",
    }),
  );
}

export function downloadProductMappingValidationReport(
  rows: ProductMappingReportRow[],
): void {
  downloadCsv(
    "product_mapping_validation_report.csv",
    buildProductMappingReportCsv(rows, {
      SUCCESS: "READY",
      FAILED: "FAILED",
      SKIPPED: "SKIPPED",
    }),
  );
}

export type ProductMappingExportRow = {
  drugId: string;
  drugName: string;
  productKnowledgeName: string;
  productKnowledgeSlug: string;
};

export function downloadAllProductMappings(
  mappings: ProductMappingExportRow[],
): void {
  const headers = [
    "DVDMS Drug ID",
    "DVDMS Drug Name",
    "Product Knowledge Name",
    "Product Knowledge Slug",
  ];
  const rows = [
    headers.map((h) => `"${h}"`).join(","),
    ...mappings.map((row) =>
      [
        row.drugId,
        row.drugName,
        row.productKnowledgeName,
        row.productKnowledgeSlug,
      ]
        .map((cell) => `"${cell.replace(/"/g, '""')}"`)
        .join(","),
    ),
  ];
  downloadCsv("product_mappings.csv", "\uFEFF" + rows.join("\n"));
}

export const keysOf = <T extends object>(obj: T) =>
  Object.keys(obj) as (keyof T)[];

export const entriesOf = <T extends object>(obj: T) =>
  Object.entries(obj) as [keyof T, T[keyof T]][];

export const formatName = (
  user: { first_name: string; last_name: string; username: string },
  _hidePrefixSuffix?: boolean,
) =>
  [user.first_name, user.last_name]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ") || user.username;

/** Reads every page of a paginated list, `LIST_FETCH_LIMIT` rows at a time. */
export const listAll = async <T>(
  fetchPage: (offset: number) => Promise<{ count: number; results: T[] }>,
) => {
  const rows: T[] = [];
  for (let offset = 0; ; offset += LIST_FETCH_LIMIT) {
    const page = await fetchPage(offset);
    rows.push(...page.results);
    if (page.results.length === 0 || rows.length >= page.count) break;
  }
  return rows;
};
