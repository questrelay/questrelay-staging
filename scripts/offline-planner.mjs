import { fileURLToPath } from "node:url";
import { createServer } from "vite";

// Data tools load the planner's TypeScript without running a browser client.
export function loadOfflinePlanner() {
  return createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
}
