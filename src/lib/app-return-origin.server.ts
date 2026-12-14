import "server-only";
import { headers } from "next/headers";
import { appOriginForHost } from "./app-origin";

// Keep return links on the browser's own domain. Background operations without
// a request use the deployment default, never a user-supplied return address.
export async function appReturnOrigin(configured: string) {
  let host: string | null;
  try {
    host = (await headers()).get("host");
  } catch {
    return configured;
  }
  return appOriginForHost(configured, host);
}
