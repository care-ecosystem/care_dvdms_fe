/// <reference types="vite/client" />

interface Window {
  CARE_API_URL: string;
  __CARE_PLUGIN_RUNTIME__?: {
    meta: Record<string, { config?: Record<string, unknown> }>;
  };
}

declare module "virtual:typst-compiler-wasm" {
  const url: string;
  export default url;
}
