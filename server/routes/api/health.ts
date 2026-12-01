import { healthResponse } from "../../../src/lib/farm-status.server";

export default function healthRoute() {
  return healthResponse();
}
