"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { message, read } from "../client";
import { Overview, type Metrics } from "./overview";
import styles from "./admin.module.css";

// Refresh with the current tab's credentials and clear stale results on lost access.
export default function AdminPage() {
  const [data, setData] = useState<Metrics>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    // Avoid overlapping reads when the operator manually refreshes.
    async function load() {
      setBusy(true);
      try {
        const result = await read<Metrics>("/api/admin/metrics", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (controller.signal.aborted) return;
        setData(result);
        setError("");
      } catch (err) {
        if (controller.signal.aborted) return;
        setData(undefined);
        setError(message(err));
      } finally {
        if (!controller.signal.aborted) {
          setBusy(false);
          timer = setTimeout(load, 60000);
        }
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [refresh]);

  return (
    <main className={styles.shell}>
      <div className={styles.top}>
        <Link href="/">← Folio</Link>
        <span>Administration</span>
      </div>
      <div className={styles.heading}>
        <h1>Usage overview</h1>
        <div>
          {data && (
            <small>Updated {new Date(data.updated).toLocaleTimeString()}</small>
          )}
          <button disabled={busy} onClick={() => setRefresh(refresh + 1)}>
            {busy ? "Updating…" : "Refresh ↻"}
          </button>
        </div>
      </div>
      {error && (
        <div role="alert" className={styles.panel}>
          {error} <Link href="/">Return to Folio</Link>
        </div>
      )}
      {data && <Overview data={data} />}
    </main>
  );
}
