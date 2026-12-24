import modulePackage from "../package.json" with { type: "json" };
import { startRouterPage } from "../../../packages/router-runtime/src/frontend/main.js";
import { createRouterSetupTour } from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";
import type { RouterHeaderIcon } from "../../../packages/router-runtime/src/frontend/RouterView.js";
import { ROSS_ULTRIX_SETUP_GUIDE } from "./setup-guide.js";

/** Ross logo vector from `ui/logo.svg`, rendered inside Hubble's 20x20 header icon slot. */
const ROSS_HEADER_ICON: RouterHeaderIcon = {
  viewBox: "-14 -14 1193 854",
  width: 20,
  height: 14,
  fill: "#DF0413",
  fillRule: "evenodd",
  path: "M331,0 L103,572 L0,825 L309,825 L402,591 L436,511 L487,511 L512,514 L533,525 L545,539 L552,554 L640,825 L1012,825 L953,705 L882,567 L856,527 L820,482 L823,480 L858,474 L912,457 L947,442 L982,424 L1020,400 L1050,377 L1084,344 L1099,326 L1123,290 L1142,251 L1154,216 L1162,178 L1164,135 L1161,117 L1151,90 L1138,70 L1130,61 L1110,45 L1092,35 L1068,25 L1037,16 L1003,9 L948,2 L903,0Z M836,202 L839,213 L839,234 L835,251 L824,274 L812,291 L792,310 L771,324 L754,332 L733,339 L711,343 L500,343 L564,178 L572,163 L723,161 L775,164 L799,170 L815,178 L830,192Z",
};

startRouterPage({
  version: modulePackage.version,
  headerIcon: ROSS_HEADER_ICON,
  setupGuide: createRouterSetupTour(ROSS_ULTRIX_SETUP_GUIDE),
});
