import { apis } from "@/apis";
import { HttpMethod, PaginatedResponse } from "@/apis/types";
import { LIST_ALL_PAGE_SIZE } from "@/lib/constants";

/**
 * Reads every page of a list. The first page reports the total count; the
 * rest are fetched together in batch requests; a failed page throws.
 */
export const listAllBatched = async <T, P extends Record<string, unknown>>({
  url,
  params,
  getKey,
  fetchFirstPage,
}: {
  url: string;
  params: P;
  getKey: (row: T) => string;
  fetchFirstPage: (
    pageParams: P & { limit: number },
  ) => Promise<PaginatedResponse<T>>;
}) => {
  const firstPage = await fetchFirstPage({
    ...params,
    limit: LIST_ALL_PAGE_SIZE,
  });

  const remainingOffsets: number[] = [];
  for (
    let offset = LIST_ALL_PAGE_SIZE;
    offset < firstPage.count;
    offset += LIST_ALL_PAGE_SIZE
  ) {
    remainingOffsets.push(offset);
  }
  if (remainingOffsets.length === 0) return firstPage.results;

  const response = await apis.batchRequests.createChunked({
    requests: remainingOffsets.map((offset) => ({
      url,
      method: HttpMethod.GET,
      body: { ...params, limit: LIST_ALL_PAGE_SIZE, offset },
      reference_id: `page_${offset}`,
    })),
  });

  const rows = [
    ...firstPage.results,
    ...response.results.flatMap((result) => {
      if (result.status_code >= 400) {
        throw new Error(`Failed to load ${result.reference_id} of ${url}`);
      }
      return (result.data as PaginatedResponse<T>).results;
    }),
  ];
  // Pages can overlap when rows are created while they are being fetched.
  return [...new Map(rows.map((row) => [getKey(row), row])).values()];
};
