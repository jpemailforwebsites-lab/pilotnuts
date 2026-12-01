import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { FieldApp } from "@/components/field/field-app";
import { emptyBook, isUnreachable, type BookSeed } from "@/lib/field/offline";
import { AppErrorComponent } from "@/lib/error-component";
import { listBook } from "@/lib/field/server";
import { readActiveFarmId } from "@/lib/field/account-scope";
import { readPhoneAccount } from "@/lib/field/account-scope";
import { loadLocal } from "@/lib/sync/local";
import { pickPhoneBook, readPhoneJournal } from "@/lib/sync/phone-keep";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { SIGNING_IN_LINE, clearSignInReturn, signInBoot } from "@/lib/auth/sign-in-return";
import { readSignInReturning } from "@/lib/auth/sign-in-boot";

type HomeData = BookSeed & { signingIn: boolean };

async function signingInNow(search: string): Promise<boolean> {
  if (typeof document !== "undefined" && signInBoot(search, document.cookie).returning) return true;
  try {
    return await readSignInReturning({ data: search });
  } catch {
    return false;
  }
}

async function offlineSeed(): Promise<BookSeed | null> {
  const accountId = readPhoneAccount();
  if (!accountId) return null;
  const picked = pickPhoneBook(await loadLocal(accountId), readPhoneJournal(accountId));
  if (!picked) return null;
  const fields = picked.fields?.length ? picked.fields : picked.bases ?? [];
  return { settings: picked.settings, fields };
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("offline")), ms);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

export const Route = createFileRoute("/")({
  staleTime: 60_000,
  loader: async ({ location }): Promise<HomeData> => {
    const href = location.href ?? "";
    const search = href.includes("?") ? href.slice(href.indexOf("?")) : "";
    const signingIn = await signingInNow(search);
    const finish = (seed: BookSeed): HomeData => ({ ...seed, signingIn });
    if (typeof window === "undefined") return finish(emptyBook());
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return finish((await offlineSeed()) ?? emptyBook());
    }
    try {
      const work = listBook({ data: { farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } });
      return finish(await withTimeout(work, 3000));
    } catch (err) {
      if (typeof window !== "undefined" && (isUnreachable(err) || (err instanceof Error && err.message === "offline"))) {
        return finish((await offlineSeed()) ?? emptyBook());
      }
      if (isUnreachable(err)) return finish(emptyBook());
      throw err;
    }
  },
  errorComponent: OfflineOrError,
  component: Home,
});

function OfflineOrError(props: ErrorComponentProps) {
  if (!isUnreachable(props.error)) return <AppErrorComponent {...props} />;
  return <FieldApp seed={emptyBook()} />;
}

function BootSplash({ signingIn }: { signingIn: boolean }) {
  return (
    <main className="app-shell" style={{ minHeight: "100dvh", padding: "28px 20px", color: "#EDE4D4", background: "#0B100C" }}>
      <p style={{ margin: 0, letterSpacing: "0.18em", fontSize: 13 }}>FIELDVIEW</p>
      {signingIn ? <p style={{ margin: "10px 0 0", color: "#a9b5aa", font: "400 14px/20px Outfit, system-ui, sans-serif" }}>{SIGNING_IN_LINE}</p> : null}
    </main>
  );
}

function Home() {
  const data = Route.useLoaderData();
  const session = useCurrentUserState();
  const [mounted, setMounted] = useState(false);
  const [hold, setHold] = useState(data.signingIn);
  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    if (!data.signingIn) return;
    if (!session.isPending) {
      clearSignInReturn();
      setHold(false);
    }
  }, [data.signingIn, session.isPending]);
  useEffect(() => {
    if (!data.signingIn) return;
    const timer = window.setTimeout(() => setHold(false), 12000);
    return () => window.clearTimeout(timer);
  }, [data.signingIn]);
  if (!mounted || (data.signingIn && hold)) return <BootSplash signingIn={data.signingIn} />;
  return <FieldApp seed={data} />;
}
