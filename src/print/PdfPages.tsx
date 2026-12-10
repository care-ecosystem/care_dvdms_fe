import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";

import { Skeleton } from "@/components/ui/skeleton";

const MAX_PAGE_WIDTH = 900;

// A worker script must be same-origin, so a blob loads the plugin's script.
const workerUrl = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).href;
pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
  new Blob([`import "${workerUrl}";`], { type: "text/javascript" }),
);

const PageSkeleton = () => (
  <Skeleton className="mx-auto mb-6 aspect-210/297 w-full rounded-md" />
);

export function PdfPages({ url }: { url: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>();
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="w-full">
      <Document
        file={url}
        suspense={false}
        onLoadSuccess={({ numPages }) => setPageCount(numPages)}
        loading={<PageSkeleton />}
      >
        {width !== undefined &&
          Array.from({ length: pageCount }, (_, i) => (
            <Page
              key={i}
              pageNumber={i + 1}
              width={Math.min(width, MAX_PAGE_WIDTH)}
              renderAnnotationLayer={false}
              renderTextLayer={false}
              loading={<PageSkeleton />}
              className="mx-auto mb-6 w-fit overflow-hidden rounded-sm bg-white shadow-xl"
            />
          ))}
      </Document>
    </div>
  );
}
