import { useEffect } from "react";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { registerShellWorker } from "@/lib/field/cache-policy";
import { FV_BUILT_AT, FV_SHA } from "@/lib/build-stamp";
import "../styles.css";
import appCss from "../styles.css?url";
import appCssInline from "../styles.css?inline";
import "../restore-data.css";
import restoreDataInline from "../restore-data.css?inline";
import "../restore-stock.css";
import restoreStockInline from "../restore-stock.css?inline";
import "../restore-scroll.css";
import restoreScrollInline from "../restore-scroll.css?inline";
import "../restore-soil.css";
import restoreSoilInline from "../restore-soil.css?inline";
import "../restore-data-shared.css";
import restoreDataSharedInline from "../restore-data-shared.css?inline";
import "../restore-sheets.css";
import restoreSheetsInline from "../restore-sheets.css?inline";
import "../s9-soil-style.css";
import s9SoilStyleInline from "../s9-soil-style.css?inline";
import "../s10-soil-tap.css";
import s10SoilTapInline from "../s10-soil-tap.css?inline";
import "../restore-proc.css";
import restoreProcInline from "../restore-proc.css?inline";
import "../labor-compact.css";
import laborCompactInline from "../labor-compact.css?inline";
import "../season-ui.css";
import seasonUiInline from "../season-ui.css?inline";
import seasonUiCss from "../season-ui.css?url";
import "../foliar-budget.css";
import foliarBudgetCss from "../foliar-budget.css?url";
import foliarBudgetInline from "../foliar-budget.css?inline";
import "../water-landing.css";
import waterLandingInline from "../water-landing.css?inline";
import "../nav-chrome.css";
import navChromeInline from "../nav-chrome.css?inline";
import "../account-menu.css";
import accountMenuInline from "../account-menu.css?inline";
import "../lab-results.css";
import labResultsInline from "../lab-results.css?inline";

const SW_BOOT = `(function(){if(!("serviceWorker"in navigator))return;var KEY="fv.swBoot38";var REV="v=38";var cur=navigator.serviceWorker.controller;if(cur&&cur.scriptURL.indexOf(REV)>=0){try{sessionStorage.setItem(KEY,"1")}catch(e){}}navigator.serviceWorker.addEventListener("controllerchange",function(){var next=navigator.serviceWorker.controller;if(!next||next.scriptURL.indexOf(REV)<0)return;var seen=false;try{seen=sessionStorage.getItem(KEY)==="1"}catch(e){}if(seen)return;try{sessionStorage.setItem(KEY,"1")}catch(e){}location.reload()});navigator.serviceWorker.getRegistrations().then(function(regs){return Promise.all(regs.filter(function(r){return !r.active||r.active.scriptURL.indexOf(REV)<0}).map(function(r){return r.unregister()}))}).then(function(){return navigator.serviceWorker.register("/sw.js?v=38",{scope:"/",updateViaCache:"none"})}).catch(function(){})})();`;

/** Dev serves `/src/styles.css` as a JS module unless the URL asks for CSS. The preview fetches styles without a CSS Accept header, so the bare URL comes back as script and the page renders unstyled. */
const stylesheetHref = import.meta.env.DEV
  ? `${appCss}${String(appCss).includes("?") ? "&" : "?"}direct`
  : appCss;

/** Published pages keep the CSS in the document. A saved stylesheet response was coming back as the wrong file, so the link loaded and the browser applied nothing. */
const inlineCss = import.meta.env.PROD
  ? String(appCssInline).replace(/<\/(style)/gi, "<\\/$1") + String(appCssInline && "\n" + restoreDataInline + "\n" + restoreStockInline + "\n" + restoreScrollInline + "\n" + restoreSoilInline + "\n" + restoreDataSharedInline + "\n" + restoreSheetsInline + "\n" + s9SoilStyleInline + "\n" + s10SoilTapInline + "\n" + restoreProcInline + "\n" + laborCompactInline + "\n" + seasonUiInline + "\n" + foliarBudgetInline + "\n" + waterLandingInline + "\n" + navChromeInline + "\n" + accountMenuInline + "\n" + labResultsInline).replace(/<\/(style)/gi, "<\\/$1")
  : "";

function RootDocument() {
  useEffect(() => {
    registerShellWorker();
  }, []);
  return (
    <html lang="en" data-fv-build={FV_SHA} data-fv-built={FV_BUILT_AT} suppressHydrationWarning>
      <head>
        {inlineCss ? <style dangerouslySetInnerHTML={{ __html: inlineCss }} /> : null}
        <HeadContent />
      </head>
      <body>
        <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: SW_BOOT }} />
        <PreviewHostBridge />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "FieldView" },
      { name: "description", content: "Field book for the vines you walk." },
      { name: "theme-color", content: "#0B100C" },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "32x32" },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: stylesheetHref },
      { rel: "stylesheet", href: import.meta.env.DEV ? `${seasonUiCss}${String(seasonUiCss).includes("?") ? "&" : "?"}direct` : seasonUiCss },
      { rel: "stylesheet", href: import.meta.env.DEV ? `${foliarBudgetCss}${String(foliarBudgetCss).includes("?") ? "&" : "?"}direct` : foliarBudgetCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600&family=Source+Serif+4:wght@600&display=swap",
      },
    ],
  }),
  component: RootDocument,
});
