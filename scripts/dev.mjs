import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = process.cwd();
const devDir = path.join(root, ".next", "dev");
const routesFile = path.join(devDir, "types", "routes.d.ts");
const validatorFile = path.join(devDir, "types", "validator.ts");

const requiredRoutes = [
  '"/ordens-de-servico/[id]"',
  '"/ordens-de-servico/[id]/imprimir"',
];

function devRouteIndexIsHealthy() {
  if (!fs.existsSync(routesFile) || !fs.existsSync(validatorFile)) {
    return false;
  }
  const routesContent = fs.readFileSync(routesFile, "utf8");
  const validatorContent = fs.readFileSync(validatorFile, "utf8");
  const hasRoutes = requiredRoutes.every((route) => routesContent.includes(route));
  const hasValidatorTail = validatorContent.includes("ordens-de-servico/[id]/imprimir/page");
  const hasCorruptOverlap = /\n\s*sx\s*\n/.test(validatorContent);
  return hasRoutes && hasValidatorTail && !hasCorruptOverlap;
}

if (fs.existsSync(devDir) && !devRouteIndexIsHealthy()) {
  fs.rmSync(devDir, { recursive: true, force: true });
}

const nextBin = require.resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (!child.killed) {
      child.kill(signal);
    }
  });
}

let healed = false;
const timer = setInterval(() => {
  if (child.killed || child.exitCode !== null) {
    clearInterval(timer);
    return;
  }
  if (!fs.existsSync(routesFile)) return;
  const routesContent = fs.readFileSync(routesFile, "utf8");
  if (!routesContent.includes('"/dashboard"')) return;
  if (devRouteIndexIsHealthy()) {
    clearInterval(timer);
    return;
  }
  if (!healed) {
    healed = true;
    const printPage = path.join(root, "src", "app", "(dashboard)", "ordens-de-servico", "[id]", "imprimir", "page.tsx");
    if (fs.existsSync(printPage)) {
      const now = new Date();
      fs.utimesSync(printPage, now, now);
    }
  }
}, 2000);
timer.unref();

child.on("exit", (code, signal) => {
  clearInterval(timer);
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
