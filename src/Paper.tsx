import { computeTotals, currencyDecimals, formatMoney } from "./calc";
import { dueDate, type Doc } from "./store";

const dateFmt = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

function Party({ title, p }: { title: string; p: Doc["from"] }) {
  return (
    <div className="party">
      <h4>{title}</h4>
      <p className="strong">{p.name || "—"}</p>
      {p.address && <p className="pre">{p.address}</p>}
      {p.email && <p>{p.email}</p>}
      {p.taxId && <p>Tax ID: {p.taxId}</p>}
    </div>
  );
}

export function Paper({ doc }: { doc: Doc }) {
  const decimals = currencyDecimals(doc.currency);
  const totals = computeTotals({
    lines: doc.lines,
    taxRate: doc.taxRate,
    taxInclusive: doc.taxInclusive,
    discountType: doc.discountType,
    discount: doc.discount,
    decimals,
  });
  const money = (n: number) => formatMoney(n, doc.currency);
  const isQuote = doc.kind === "quote";

  return (
    <article className="paper" style={{ ["--accent" as string]: doc.accent }}>
      <header className="paper-head">
        <div>
          {doc.logo && <img src={doc.logo} alt="" className="logo" />}
          <h2>{isQuote ? "Quote" : "Invoice"}</h2>
        </div>
        <dl className="meta">
          <div><dt>Number</dt><dd>{doc.number}</dd></div>
          <div><dt>Issued</dt><dd>{dateFmt(doc.issued)}</dd></div>
          <div><dt>{isQuote ? "Valid until" : "Due"}</dt><dd>{doc.termsDays === 0 && !isQuote ? "On receipt" : dateFmt(dueDate(doc))}</dd></div>
        </dl>
      </header>

      <section className="parties">
        <Party title="From" p={doc.from} />
        <Party title={isQuote ? "Prepared for" : "Bill to"} p={doc.to} />
      </section>

      <table className="items">
        <thead>
          <tr>
            <th>Description</th>
            <th className="num">Qty</th>
            <th className="num">Rate</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l) => (
            <tr key={l.id}>
              <td className="pre">
                {l.description || "—"}
                {l.taxRate !== null && l.taxRate !== doc.taxRate && (
                  <span className="note"> ({l.taxRate}% {doc.taxLabel})</span>
                )}
              </td>
              <td className="num">{l.qty}</td>
              <td className="num">{money(l.rate)}</td>
              <td className="num">{money(Math.round(l.qty * l.rate * 10 ** decimals) / 10 ** decimals)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="totals">
        <div><span>Subtotal{doc.taxInclusive ? ` (excl. ${doc.taxLabel})` : ""}</span><span>{money(totals.subtotal)}</span></div>
        {totals.discount > 0 && (
          <div><span>Discount</span><span>−{money(totals.discount)}</span></div>
        )}
        {totals.taxByRate.map((t) => (
          <div key={t.rate}>
            <span>{doc.taxLabel} {t.rate}%{doc.taxInclusive ? " (included)" : ""}</span>
            <span>{money(t.amount)}</span>
          </div>
        ))}
        <div className="grand"><span>Total</span><span>{money(totals.total)}</span></div>
      </section>

      {(doc.payment || doc.notes) && (
        <section className="foot">
          {doc.payment && (
            <div>
              <h4>Payment details</h4>
              <p className="pre">{doc.payment}</p>
            </div>
          )}
          {doc.notes && (
            <div>
              <h4>Notes</h4>
              <p className="pre">{doc.notes}</p>
            </div>
          )}
        </section>
      )}
    </article>
  );
}
