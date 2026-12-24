import modulePackage from "../package.json" with { type: "json" };
import { startRouterPage } from "../../../packages/router-runtime/src/frontend/main.js";
import { createRouterSetupTour } from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";
import { ROSS_ULTRIX_SETUP_GUIDE } from "./setup-guide.js";

startRouterPage({
  version: modulePackage.version,
  setupGuide: createRouterSetupTour(ROSS_ULTRIX_SETUP_GUIDE),
});
