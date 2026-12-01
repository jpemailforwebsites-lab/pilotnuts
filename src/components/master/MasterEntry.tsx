import { lazy, Suspense, useEffect, useState } from "react";
import { masterAccess } from "@/lib/master/master-fns";
import { showMasterEntry } from "@/lib/master/handler";

/** Loaded only after the server says this session is the owner, so its label and link stay out of everyone else's first load. */
const EntryLink = lazy(() => import("./entry-link"));

/**
 * Field-app entry point. Renders nothing until the server confirms the signed-in user is the owner.
 * Never decided on the client: no env, id or role check here.
 */
export function MasterEntry({ userId, className }: { userId: string | null; className?: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    setShow(false);
    if (!userId) return;
    let live = true;
    masterAccess()
      .then((response) => {
        if (live) setShow(showMasterEntry(response));
      })
      .catch(() => {
        if (live) setShow(false);
      });
    return () => {
      live = false;
    };
  }, [userId]);
  if (!show) return null;
  return (
    <Suspense fallback={null}>
      <EntryLink className={className} />
    </Suspense>
  );
}
