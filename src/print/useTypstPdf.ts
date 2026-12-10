import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import type { Facility } from "@/types/facility";
import { resolvePrintTheme } from "@/print/printTheme";
import type { DetailsTableContent, PrintLayout } from "@/print/types";
import { compileTypstPdf } from "@/print/typstClient";

/** Core's logo, which its print falls back to when a facility sets none. */
const DEFAULT_LOGO_URL = "/images/care_logo.svg";
const DEFAULT_MARGIN_MM = 10;
const PAPERS = {
  A4: "a4",
  A5: "a5",
  Letter: "us-letter",
  Legal: "us-legal",
} as const;
const ASSET_PATHS = {
  logo: "/assets/logo",
  headerImage: "/assets/header-image",
  footerImage: "/assets/footer-image",
};

async function fetchImage(url: string) {
  const response = await fetch(new URL(url, window.location.href), {
    mode: "cors",
    credentials: "omit",
  });
  if (!response.ok) throw new Error(`Failed to load ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Images that fail to load are left out of the document. */
async function loadAssets(urls: Record<string, string | undefined>) {
  const files: Record<string, Uint8Array> = {};
  await Promise.all(
    Object.entries(urls).map(async ([name, url]) => {
      if (!url) return;
      try {
        files[name] = await fetchImage(url);
      } catch (error) {
        console.warn(`Print: couldn't load the ${name}`, error);
      }
    }),
  );
  return files;
}

export function useTypstPdf({
  facility,
  title,
  pageLabel,
  content,
}: {
  facility: Facility | undefined;
  title: string;
  /** Contains `{current}` and `{total}`. */
  pageLabel: string;
  content: DetailsTableContent | undefined;
}) {
  const template = useMemo(
    () =>
      facility?.print_templates?.find((tpl) => tpl.slug === "request_order") ??
      facility?.print_templates?.find((tpl) => tpl.slug === "default"),
    [facility],
  );

  const assetUrls = useMemo(() => {
    const branding = template?.branding;
    return {
      logo: branding?.header_image?.url
        ? undefined
        : (branding?.logo?.url ?? DEFAULT_LOGO_URL),
      headerImage: branding?.header_image?.url,
      footerImage: branding?.footer_image?.url,
    };
  }, [template]);

  const assets = useQuery({
    queryKey: ["dvdms_print_assets", assetUrls],
    queryFn: () =>
      loadAssets({
        [ASSET_PATHS.logo]: assetUrls.logo,
        [ASSET_PATHS.headerImage]: assetUrls.headerImage,
        [ASSET_PATHS.footerImage]: assetUrls.footerImage,
      }),
    staleTime: Infinity,
  });

  const layout = useMemo<PrintLayout | undefined>(() => {
    if (!facility || !assets.data) return;
    const { page, branding } = template ?? {};
    const margin = page?.margin;
    const has = (path: string) => path in assets.data;
    return {
      title,
      page: {
        paper: PAPERS[page?.size ?? "A4"] ?? "a4",
        flipped: page?.orientation === "landscape",
        margin: {
          top: margin?.top ?? DEFAULT_MARGIN_MM,
          right: margin?.right ?? DEFAULT_MARGIN_MM,
          bottom: margin?.bottom ?? DEFAULT_MARGIN_MM,
          left: margin?.left ?? DEFAULT_MARGIN_MM,
        },
      },
      header: {
        hidden: false,
        image: has(ASSET_PATHS.headerImage)
          ? {
              path: ASSET_PATHS.headerImage,
              max_height: branding?.header_image?.height || null,
            }
          : null,
        logo: has(ASSET_PATHS.logo)
          ? {
              path: ASSET_PATHS.logo,
              width: branding?.logo?.width || null,
              height: branding?.logo?.height || null,
              alignment: branding?.logo?.alignment ?? "right",
            }
          : null,
        facility: {
          name: facility.name,
          address: facility.address || null,
          phone: facility.phone_number || null,
        },
      },
      footer_image: has(ASSET_PATHS.footerImage)
        ? {
            path: ASSET_PATHS.footerImage,
            max_height: branding?.footer_image?.height || null,
          }
        : null,
      watermark: null,
      status_watermark: null,
      labels: { page_x_of_y: pageLabel },
    };
  }, [facility, assets.data, template, title, pageLabel]);

  const pdf = useQuery({
    queryKey: ["dvdms_print_pdf", layout, content],
    queryFn: () =>
      compileTypstPdf({
        template: "details-table",
        data: { layout, content },
        theme: resolvePrintTheme(),
        files: assets.data!,
      }),
    enabled: !!layout && !!content,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });

  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!pdf.data) return setUrl(undefined);
    const objectUrl = URL.createObjectURL(
      new Blob([pdf.data as BlobPart], { type: "application/pdf" }),
    );
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [pdf.data]);

  return {
    url,
    error: pdf.error ?? assets.error,
    isLoading: !url && !pdf.error && !assets.error,
  };
}
