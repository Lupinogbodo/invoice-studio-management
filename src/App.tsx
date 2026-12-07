import { useEffect, useRef, useState } from "react";
import { AccountPanel } from "./AccountPanel";
import { Paper } from "./Paper";
import { CURRENCIES, PAYMENT_TERMS, TAX_PRESETS } from "./presets";
import {
  blankDoc,
  blankLine,
  exportJson,
  importJson,
  load,
  resizeImage,
  save,
  type Doc,
  type Persisted,
} from "./store";
import { useSync } from "./useSync";

export default function App() {
  const [state, setState] = useState<Persisted>(load);
  const [notice, setNotice] = useState<string | null>(null);
  const [storageOk, setStorageOk] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const doc = state.current;
  const sync = useSync(state, setState);

  useEffect(() => {
    setStorageOk(save(state));
  }, [state]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const patch = (p: Partial<Doc>) =>
    setState((s) => ({ ...s, current: { ...s.current, ...p, updatedAt: Date.now() } }));
  const patchParty = (who: "from" | "to", p: Partial<Doc["from"]>) => patch({ [who]: { ...doc[who], ...p } });

  const updateLine = (id: string, p: Partial<Doc["lines"][number]>) =>
    patch({ lines: doc.lines.map((l) => (l.id === id ? { ...l, ...p } : l)) });

  const commit = () =>
    setState((s) => {
      const others = s.saved.filter((d) => d.id !== s.current.id);
      return { ...s, saved: [{ ...s.current }, ...others] };
    });

  const startNew = (kind: Doc["kind"]) => {
    commit();
    setState((s) => ({ ...s, current: blankDoc(s.current, kind) }));
    setNotice(kind === "quote" ? "New quote started. Your details were carried over." : "New invoice started. Your details were carried over.");
  };

  const openSaved = (d: Doc) => {
    commit();
    setState((s) => ({ ...s, current: d }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const removeSaved = (id: string) =>
    setState((s) => ({
      ...s,
      saved: s.saved.filter((d) => d.id !== id),
      // Remembered so the deletion reaches the server even if you are offline right now.
      pendingDeletes: sync.user ? [...new Set([...(s.pendingDeletes ?? []), id])] : s.pendingDeletes,
    }));

  const applyPreset = (country: string) => {
    const p = TAX_PRESETS.find((x) => x.country === country);
    if (!p) return;
    patch({ taxRate: p.rate, taxLabel: p.label, currency: p.currency });
  };

  const onLogo = async (file?: File) => {
    if (!file) return;
    try {
      patch({ logo: await resizeImage(file) });
    } catch (e) {
      setNotice((e as Error).message);
    }
  };

  const doExport = () => {
    commit();
    const blob = new Blob([exportJson(state)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `invoice-studio-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const doImport = async (file?: File) => {
    if (!file) return;
    try {
      setState(importJson(await file.text()));
      setNotice("Backup restored.");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const isQuote = doc.kind === "quote";

  return (
    <div className="shell">
      <header className="bar no-print">
        <div className="brand">
          <span className="mark" aria-hidden>IS</span>
          <div>
            <h1>Invoice Studio</h1>
            <p>Works offline in your browser. Sign in only if you want cloud sync.</p>
          </div>
        </div>
        <div className="actions">
          <AccountPanel user={sync.user} status={sync.status} onSignIn={sync.signIn} onSignOut={sync.signOut} onSync={sync.syncNow} />
          <button type="button" onClick={() => startNew("invoice")}>New invoice</button>
          <button type="button" onClick={() => startNew("quote")}>New quote</button>
          <button type="button" className="primary" onClick={() => { commit(); window.print(); }}>
            Save as PDF
          </button>
        </div>
      </header>

      {notice && <div className="toast no-print" role="status">{notice}</div>}
      {!storageOk && (
        <div className="banner no-print" role="alert">
          Your browser blocked saving. Changes will be lost when you close this tab, so export a backup.
        </div>
      )}

      <div className="layout">
        <form className="editor no-print" onSubmit={(e) => e.preventDefault()}>
          <fieldset>
            <legend>{isQuote ? "Quote" : "Invoice"} details</legend>
            <div className="grid3">
              <label>Number<input value={doc.number} onChange={(e) => patch({ number: e.target.value })} /></label>
              <label>Issue date<input type="date" value={doc.issued} onChange={(e) => patch({ issued: e.target.value })} /></label>
              <label>
                {isQuote ? "Valid for" : "Payment terms"}
                <select value={doc.termsDays} onChange={(e) => patch({ termsDays: Number(e.target.value) })}>
                  {PAYMENT_TERMS.map((t) => <option key={t.days} value={t.days}>{t.label}</option>)}
                </select>
              </label>
            </div>
          </fieldset>

          <fieldset>
            <legend>From (you)</legend>
            <div className="logo-row">
              {doc.logo ? <img src={doc.logo} alt="Your logo" /> : <span className="logo-empty">No logo</span>}
              <button type="button" onClick={() => logoRef.current?.click()}>{doc.logo ? "Change logo" : "Add logo"}</button>
              {doc.logo && <button type="button" className="link" onClick={() => patch({ logo: null })}>Remove</button>}
              <input ref={logoRef} type="file" accept="image/*" hidden onChange={(e) => onLogo(e.target.files?.[0])} />
            </div>
            <label>Name or business<input value={doc.from.name} onChange={(e) => patchParty("from", { name: e.target.value })} /></label>
            <label>Address<textarea rows={3} value={doc.from.address} onChange={(e) => patchParty("from", { address: e.target.value })} /></label>
            <div className="grid2">
              <label>Email<input type="email" value={doc.from.email} onChange={(e) => patchParty("from", { email: e.target.value })} /></label>
              <label>Tax ID<input value={doc.from.taxId} onChange={(e) => patchParty("from", { taxId: e.target.value })} /></label>
            </div>
          </fieldset>

          <fieldset>
            <legend>{isQuote ? "Prepared for" : "Bill to"}</legend>
            <label>Client name<input value={doc.to.name} onChange={(e) => patchParty("to", { name: e.target.value })} /></label>
            <label>Address<textarea rows={3} value={doc.to.address} onChange={(e) => patchParty("to", { address: e.target.value })} /></label>
            <div className="grid2">
              <label>Email<input type="email" value={doc.to.email} onChange={(e) => patchParty("to", { email: e.target.value })} /></label>
              <label>Tax ID<input value={doc.to.taxId} onChange={(e) => patchParty("to", { taxId: e.target.value })} /></label>
            </div>
          </fieldset>

          <fieldset>
            <legend>Items</legend>
            {doc.lines.map((l) => (
              <div className="line" key={l.id}>
                <textarea
                  rows={2}
                  placeholder="Description"
                  aria-label="Description"
                  value={l.description}
                  onChange={(e) => updateLine(l.id, { description: e.target.value })}
                />
                <label>Qty<input type="number" min={0} step="any" value={l.qty} onChange={(e) => updateLine(l.id, { qty: e.target.valueAsNumber || 0 })} /></label>
                <label>Rate<input type="number" min={0} step="any" value={l.rate} onChange={(e) => updateLine(l.id, { rate: e.target.valueAsNumber || 0 })} /></label>
                <label>
                  Tax %
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder={String(doc.taxRate)}
                    value={l.taxRate ?? ""}
                    onChange={(e) => updateLine(l.id, { taxRate: e.target.value === "" ? null : e.target.valueAsNumber })}
                  />
                </label>
                <button
                  type="button"
                  className="icon"
                  aria-label="Remove line"
                  disabled={doc.lines.length === 1}
                  onClick={() => patch({ lines: doc.lines.filter((x) => x.id !== l.id) })}
                >
                  ×
                </button>
              </div>
            ))}
            <button type="button" onClick={() => patch({ lines: [...doc.lines, blankLine()] })}>+ Add item</button>
          </fieldset>

          <fieldset>
            <legend>Currency, tax and discount</legend>
            <div className="grid2">
              <label>
                Country preset
                <select defaultValue="" onChange={(e) => applyPreset(e.target.value)}>
                  <option value="">Choose to fill in tax and currency</option>
                  {TAX_PRESETS.map((p) => <option key={p.country} value={p.country}>{p.country} · {p.label} {p.rate}%</option>)}
                </select>
              </label>
              <label>
                Currency
                <select value={doc.currency} onChange={(e) => patch({ currency: e.target.value })}>
                  {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
            </div>
            <div className="grid3">
              <label>Tax name<input value={doc.taxLabel} onChange={(e) => patch({ taxLabel: e.target.value })} /></label>
              <label>Tax rate %<input type="number" min={0} step="any" value={doc.taxRate} onChange={(e) => patch({ taxRate: e.target.valueAsNumber || 0 })} /></label>
              <label>
                Prices
                <select value={doc.taxInclusive ? "in" : "ex"} onChange={(e) => patch({ taxInclusive: e.target.value === "in" })}>
                  <option value="ex">exclude tax</option>
                  <option value="in">include tax</option>
                </select>
              </label>
            </div>
            <div className="grid2">
              <label>
                Discount
                <input type="number" min={0} step="any" value={doc.discount} onChange={(e) => patch({ discount: e.target.valueAsNumber || 0 })} />
              </label>
              <label>
                Discount type
                <select value={doc.discountType} onChange={(e) => patch({ discountType: e.target.value as Doc["discountType"] })}>
                  <option value="percent">Percent</option>
                  <option value="fixed">Fixed amount</option>
                </select>
              </label>
            </div>
            <p className="hint">Presets are common standard rates to start from. Check your own tax authority for what applies to you.</p>
          </fieldset>

          <fieldset>
            <legend>Payment and notes</legend>
            <label>Payment details<textarea rows={3} placeholder="Bank name, account number, mobile money, payment link…" value={doc.payment} onChange={(e) => patch({ payment: e.target.value })} /></label>
            <label>Notes<textarea rows={3} placeholder="Thank you for your business." value={doc.notes} onChange={(e) => patch({ notes: e.target.value })} /></label>
            <label className="color">Accent colour<input type="color" value={doc.accent} onChange={(e) => patch({ accent: e.target.value })} /></label>
          </fieldset>

          <fieldset>
            <legend>Saved documents</legend>
            {state.saved.length === 0 ? (
              <p className="hint">Documents are saved here when you start a new one or press Save as PDF.</p>
            ) : (
              <ul className="saved">
                {state.saved.map((d) => (
                  <li key={d.id}>
                    <button type="button" className="link" onClick={() => openSaved(d)}>
                      {d.number} · {d.to.name || "No client"}
                    </button>
                    <span className="kind">{d.kind}</span>
                    <button type="button" className="link danger" onClick={() => removeSaved(d.id)}>Delete</button>
                  </li>
                ))}
              </ul>
            )}
            <div className="btns">
              <button type="button" onClick={doExport}>Export backup</button>
              <button type="button" onClick={() => fileRef.current?.click()}>Import backup</button>
              <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => doImport(e.target.files?.[0])} />
            </div>
          </fieldset>
        </form>

        <div className="preview">
          <Paper doc={doc} />
          <p className="hint no-print">In the print dialog choose “Save as PDF” as the destination and turn off headers and footers.</p>
        </div>
      </div>
    </div>
  );
}
