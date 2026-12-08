import modulePackage from "../package.json" with { type: "json" };
import { startRouterPage } from "../../../packages/router-runtime/src/frontend/main.js";

startRouterPage({ version: modulePackage.version });
