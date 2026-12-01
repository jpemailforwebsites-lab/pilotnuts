import { SOURCE_COMMIT } from "@/build-stamp";

/** Replaced at bundle time by Vite `define`. The clock of this build, not a commit. */
declare const __FV_BUILD_AT__: string;

/** Menu, html, health, and /fv-build.txt all read this and nothing else. */
export const FV_SHA: string = SOURCE_COMMIT;
export const FV_BUILT_AT: string = __FV_BUILD_AT__;
