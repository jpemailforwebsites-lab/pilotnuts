import { createServerFn } from "@tanstack/react-start";
import { signInBoot } from "./sign-in-return";

/** Cookie check stays on the server. The client route only receives true or false. */
export const readSignInReturning = createServerFn({ method: "GET" })
  .validator((search: string) => (typeof search === "string" ? search : ""))
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const cookie = getRequest()?.headers.get("cookie") ?? "";
    return signInBoot(data, cookie).returning;
  });
