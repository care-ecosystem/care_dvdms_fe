// `vite build --watch` breaks @originjs/vite-plugin-federation on its second build (it reuses emitted
// file ids from the first one), so rebuild from scratch on every change instead.
import { spawn } from "node:child_process";
import { existsSync, watch } from "node:fs";

let building = false;
let queued = false;
let timer;

const build = () => {
  if (building) {
    queued = true;
    return;
  }
  building = true;
  spawn(process.execPath, ["node_modules/vite/bin/vite.js", "build"], {
    stdio: "inherit",
  }).on("close", () => {
    building = false;
    if (queued) {
      queued = false;
      build();
    }
  });
};

const watchDir = (dir) =>
  watch(dir, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(build, 300);
  }).on("error", () => watchDir(dir));

for (const dir of ["src", "public", "plugins"]) {
  if (existsSync(dir)) watchDir(dir);
}

build();
