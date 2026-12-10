import compilerUrl from "virtual:typst-compiler-wasm";
import workerUrl from "./typstWorker.ts?worker&url";

import type {
  TypstAssets,
  TypstCompileRequest,
  TypstWorkerRequest,
  TypstWorkerResponse,
} from "@/print/typstWorker";

/** Built URLs are root-relative; the host app serves from another origin. */
const fromPlugin = (url: string) => new URL(url, import.meta.url).href;

const ASSETS: TypstAssets = {
  compilerUrl: fromPlugin(compilerUrl),
  fontUrls: Object.values(
    import.meta.glob<string>("./fonts/*.ttf", {
      query: "?url",
      import: "default",
      eager: true,
    }),
  ).map(fromPlugin),
};

export class TypstCompileError extends Error {
  constructor(
    message: string,
    readonly diagnostics: string[] = [],
  ) {
    super(message);
    this.name = "TypstCompileError";
  }
}

interface Pending {
  resolve: (pdf: Uint8Array) => void;
  reject: (error: Error) => void;
}

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, Pending>();

function getWorker() {
  if (worker) return worker;

  // A worker script must be same-origin, so a blob loads the plugin's script.
  const bootstrap = new Blob([`import "${fromPlugin(workerUrl)}";`], {
    type: "text/javascript",
  });
  worker = new Worker(URL.createObjectURL(bootstrap), {
    type: "module",
    name: "typst-print",
  });
  worker.onmessage = ({ data }: MessageEvent<TypstWorkerResponse>) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if ("pdf" in data) request.resolve(data.pdf);
    else request.reject(new TypstCompileError(data.error, data.diagnostics));
  };
  worker.onerror = (event) => {
    // The worker itself failed: fail everything in flight and start a new one.
    console.error("Print worker error", event);
    const error = new TypstCompileError(
      event.message || "The print worker stopped unexpectedly",
      event.filename ? [`${event.filename}:${event.lineno}`] : [],
    );
    for (const request of pending.values()) request.reject(error);
    pending.clear();
    worker?.terminate();
    worker = undefined;
  };
  return worker;
}

export function compileTypstPdf(
  request: TypstCompileRequest,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    const message: TypstWorkerRequest = { id, assets: ASSETS, request };
    getWorker().postMessage(message);
  });
}
