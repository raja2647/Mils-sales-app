
import React, { useState, useEffect, useRef } from "react";
import "./App.css";

const STORAGE_KEY = "milkSalesData:v1";

const PRODUCTS = [
  { id: "p1", name: "Half litre", volume: "500ml", rate: 23, keywords: ["type a","Delite", "a", "half litre", "half", "500", "23"] },
  { id: "p2", name: "Premium", volume: "500ml", rate: 29, keywords: ["type b","gold","b", "premium","perusu","half", "500", "29"] },
  { id: "p3", name: "200ml (Small)", volume: "200ml", rate: 11, keywords: ["200ml", "200 ml", "small", "kutty","kutti", "200", "11"] },
];

function formatDateISO(dt = new Date()) {
  const d = new Date(dt);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateDisplay(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : { entries: [] };
  } catch (e) {
    console.error(e);
    return { entries: [] };
  }
}

function saveData(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function parseVoiceText(text) {
  const txt = text.toLowerCase();
  let product = null;
  for (const p of PRODUCTS) {
    for (const kw of p.keywords) {
      if (txt.includes(kw)) {
        product = p;
        break;
      }
    }
    if (product) break;
  }

  let qty = 1;
  const numMatch = txt.match(/(\d+)\b/);
  if (numMatch) qty = parseInt(numMatch[1], 10);
  else if (txt.match(/\bone\b/)) qty = 1;
  else if (txt.match(/\btwo\b/)) qty = 2;
  else if (txt.match(/\bthree\b/)) qty = 3;

  let name = null;
  const namePatterns = [/for\s+([a-zA-Z]+\b[ a-zA-Z-]*)/, /to\s+([a-zA-Z]+\b[ a-zA-Z-]*)/, /name\s+is\s+([a-zA-Z]+\b[ a-zA-Z-]*)/, /it's\s+([a-zA-Z]+\b[ a-zA-Z-]*)/];
  for (const p of namePatterns) {
    const m = txt.match(p);
    if (m && m[1]) {
      name = m[1].trim();
      break;
    }
  }
  
  if (!name) {
    const tokens = text.trim().split(/\s+/);
    if (tokens.length <= 4) {
      const first = tokens[0];
      if (/[A-Za-z]{2,}/.test(first)) name = first;
    }
  }

  return {
    original: text,
    product: product ? product.id : null,
    productDetectedName: product ? product.name : null,
    qty: qty,
    name: name ? capitalizeWords(name) : null,
  };
}

function capitalizeWords(s) {
  return s
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export default function MilkSalesVoiceApp() {
  const [data, setData] = useState(loadData());
  const [filterRange, setFilterRange] = useState("day");
  const [listCustomer, setListCustomer] = useState(null);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);

  const recognitionRef = useRef(null);
  const [listening, setListening] = useState(false);
  const [lastAutoEntry, setLastAutoEntry] = useState(null);
  const [lastTranscript, setLastTranscript] = useState("");

  useEffect(() => {
    saveData(data);
  }, [data]);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 768);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      recognitionRef.current = null;
      return;
    }
    const r = new SpeechRecognition();
    r.lang = "en-IN";
    r.interimResults = false;
    r.continuous = false;

    r.onresult = (ev) => {
      const transcript = Array.from(ev.results)
        .map((res) => res[0].transcript)
        .join(" ")
        .trim();
      setLastTranscript(transcript);
      const parsed = parseVoiceText(transcript);
      const entry = {
        id: `e_${Date.now()}`,
        name: parsed.name || "Unknown",
        productId: parsed.product || PRODUCTS[0].id,
        qty: parsed.qty || 1,
        date: formatDateISO(),
        rate: parsed.product ? PRODUCTS.find((p) => p.id === parsed.product).rate : PRODUCTS[0].rate,
        note: parsed.original,
        auto: true,
        settled: false,
      };
      addEntry(entry, { auto: true });
    };

    r.onerror = (ev) => {
      console.error("Speech error", ev);
    };

    recognitionRef.current = r;
  }, []);

  function startListening() {
    if (!recognitionRef.current) {
      alert("Speech recognition not supported by this browser. Use Chrome or Edge.");
      return;
    }
    try {
      recognitionRef.current.start();
      setListening(true);
      recognitionRef.current.onend = () => setListening(false);
    } catch (e) {
      console.error(e);
      setListening(false);
    }
  }

  function stopListening() {
    if (recognitionRef.current) recognitionRef.current.stop();
    setListening(false);
  }

  function addEntry(entry, opts = {}) {
    setData((d) => {
      const next = { ...d, entries: [entry, ...d.entries] };
      setLastAutoEntry(opts.auto ? entry : null);
      return next;
    });
  }

  function undoLastAuto() {
    if (!lastAutoEntry) return;
    setData((d) => ({ ...d, entries: d.entries.filter((e) => e.id !== lastAutoEntry.id) }));
    setLastAutoEntry(null);
  }

  function manualAdd(e) {
    e.preventDefault();
    const form = e.target;
    const name = form.name.value.trim();
    const productId = form.product.value;
    const qty = Number(form.qty.value) || 1;
    const date = form.date.value || formatDateISO();
    const product = PRODUCTS.find((p) => p.id === productId);
    const entry = {
      id: `e_${Date.now()}`,
      name: capitalizeWords(name || "Unknown"),
      productId,
      qty,
      date,
      rate: product.rate,
      note: "manual",
      auto: false,
      settled: false,
    };
    addEntry(entry, { auto: false });
    form.reset();
  }

  function resetForm() {
    const form = document.querySelector('.manual-form');
    if (form) form.reset();
  }

  function resetAllData() {
    if (window.confirm("Are you sure you want to reset ALL data? This cannot be undone.")) {
      setData({ entries: [] });
      setLastAutoEntry(null);
      setLastTranscript("");
    }
  }

  function resetCustomerData(customerName) {
    if (window.confirm(`Are you sure you want to reset all data for ${customerName}? This cannot be undone.`)) {
      setData((d) => ({
        ...d,
        entries: d.entries.filter((e) => e.name.toLowerCase() !== customerName.toLowerCase())
      }));
      if (listCustomer === customerName) {
        setListCustomer(null);
      }
    }
  }

  function getEntriesForDateRange(range = "day") {
    const now = new Date();
    const entries = data.entries;
    if (range === "day") {
      const todayKey = formatDateISO(now);
      return entries.filter((e) => e.date === todayKey);
    }
    if (range === "week") {
      const start = new Date(now);
      start.setDate(now.getDate() - 6);
      return entries.filter((e) => new Date(e.date) >= start);
    }
    if (range === "month") {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return entries.filter((e) => new Date(e.date) >= start);
    }
    return entries;
  }

  function customerSummary(name) {
    const all = data.entries.filter((e) => e.name.toLowerCase() === name.toLowerCase());
    const totalAmt = all.reduce((s, it) => s + it.qty * it.rate, 0);
    return { all, totalAmt };
  }

  function toggleSettle(entryId) {
    setData((d) => ({ ...d, entries: d.entries.map((e) => (e.id === entryId ? { ...e, settled: !e.settled } : e)) }));
  }

  function exportCSV(filteredEntries) {
    const headers = ["id", "date", "name", "product", "qty", "rate", "amount", "note", "settled"];
    const rows = filteredEntries.map((e) => {
      const product = PRODUCTS.find((p) => p.id === e.productId)?.name || e.productId;
      return [e.id, e.date, e.name, product, e.qty, e.rate, e.qty * e.rate, e.note, e.settled ? "yes" : "no"].join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `milk-sales-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportTXT(filteredEntries) {
    let textContent = "MILK SALES REPORT\n";
    textContent += "=================\n\n";
    
    const groupedByCustomer = filteredEntries.reduce((acc, e) => {
      const k = e.name || "Unknown";
      if (!acc[k]) acc[k] = { name: k, entries: [] };
      acc[k].entries.push(e);
      return acc;
    }, {});

    Object.values(groupedByCustomer).forEach((customer) => {
      textContent += `Customer: ${customer.name}\n`;
      textContent += "".padEnd(30, "-") + "\n";
      
      customer.entries.forEach((entry) => {
        const product = PRODUCTS.find((p) => p.id === entry.productId)?.name || entry.productId;
        const amount = entry.qty * entry.rate;
        const settled = entry.settled ? "PAID" : "UNPAID";
        textContent += `${formatDateDisplay(entry.date)} | ${entry.qty} x ${product} | ₹${amount} | ${settled}\n`;
      });
      
      const total = customer.entries.reduce((sum, entry) => sum + (entry.qty * entry.rate), 0);
      textContent += `TOTAL: ₹${total}\n\n`;
    });

    const overallTotal = filteredEntries.reduce((sum, entry) => sum + (entry.qty * entry.rate), 0);
    textContent += "".padEnd(40, "=") + "\n";
    textContent += `GRAND TOTAL: ₹${overallTotal}\n`;
    textContent += `Report Date: ${new Date().toLocaleDateString()}\n`;
    textContent += `Total Entries: ${filteredEntries.length}\n`;

    const blob = new Blob([textContent], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `milk-sales-report-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function deleteEntry(id) {
    if (!window.confirm("Delete this entry?")) return;
    setData((d) => ({ ...d, entries: d.entries.filter((e) => e.id !== id) }));
  }

  const filteredEntries = getEntriesForDateRange(filterRange);

  const groupedByCustomer = filteredEntries.reduce((acc, e) => {
    const k = e.name || "Unknown";
    if (!acc[k]) acc[k] = { name: k, entries: [] };
    acc[k].entries.push(e);
    return acc;
  }, {});

  const overallTotal = filteredEntries.reduce((s, e) => s + e.qty * e.rate, 0);

  return (
    <div className="app-container">
      <div className="main-card">
        <header className="header">
          <h1>ANBU MILK SALES</h1>
          <div className="subtitle">Local demo • Data stored in browser</div>
        </header>

        <section className="grid-section">
          <div className="sidebar">
            <h2>Products</h2>
            <ul className="products-list">
              {PRODUCTS.map((p) => (
                <li key={p.id} className="product-item">
                  <div>
                    <div className="product-name">{p.name}</div>
                    <div className="product-volume">{p.volume}</div>
                  </div>
                  <div className="product-price">₹{p.rate}</div>
                </li>
              ))}
            </ul>

            <div className="controls-section">
              <button
                className={listening ? "btn btn-stop" : "btn btn-start"}
                onClick={() => (listening ? stopListening() : startListening())}
              >
                {listening ? "Stop Listening" : "Start Voice"}
              </button>

              <div className="export-buttons">
                <button
                  className="btn btn-export"
                  onClick={() => exportCSV(filteredEntries)}
                >
                  Export CSV
                </button>
                <button
                  className="btn btn-export-txt"
                  onClick={() => exportTXT(filteredEntries)}
                >
                  Export TXT
                </button>
              </div>

              <button
                className="btn btn-reset"
                onClick={resetAllData}
              >
                Reset All Data
              </button>

              {lastAutoEntry && (
                <div className="auto-entry">
                  Auto-added: <strong>{lastAutoEntry.name}</strong> — {PRODUCTS.find((p) => p.id === lastAutoEntry.productId).name} x {lastAutoEntry.qty}
                  <div>
                    <button className="link-btn" onClick={undoLastAuto}>Undo</button>
                  </div>
                </div>
              )}

              <div className="transcript">Last transcript: {lastTranscript || "—"}</div>
            </div>
          </div>

          <div className="content">
            <h2>Add / Manual Entry</h2>
            <form className="manual-form" onSubmit={manualAdd}>
              <input name="name" placeholder="Customer name" />
              <select name="product">
                {PRODUCTS.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} — ₹{p.rate}</option>
                ))}
              </select>
              <input name="qty" type="number" min="1" defaultValue={1} />
              <input name="date" type="date" defaultValue={formatDateISO()} />
              <div className="full-width form-buttons">
                <button className="btn btn-add">Add Manually</button>
                <button type="button" className="btn btn-reset-form" onClick={resetForm}>
                  Reset Form
                </button>
              </div>
            </form>

            <div className="checkout-section">
              <h3>Filter & Daily Checkout</h3>
              <div className="filter-bar">
                <select value={filterRange} onChange={(e) => setFilterRange(e.target.value)} className="filter-select">
                  <option value="day">Today</option>
                  <option value="week">Last 7 days</option>
                  <option value="month">This month</option>
                </select>

                <div className="total-box">
                  <div className="text-gray">Total</div>
                  <div className="value">₹{overallTotal}</div>
                </div>
              </div>

              <div className="entries-container">
                {Object.values(groupedByCustomer).length === 0 && (
                  <div className="text-gray no-entries">No sales in this range yet.</div>
                )}

                {Object.values(groupedByCustomer).map((g) => {
                  const sum = g.entries.reduce((s, it) => s + it.qty * it.rate, 0);
                  const paidEntries = g.entries.filter(e => e.settled).length;
                  const unpaidEntries = g.entries.length - paidEntries;
                  
                  return (
                    <div key={g.name} className="entry-card">
                      <div className="entry-content">
                        <div className="customer-header">
                          <div className="customer-name">{g.name}</div>
                          <div className="customer-stats">
                            <div className="total-entries">{g.entries.length} entries</div>
                            <div className="payment-status">
                              <span className="paid-count">{paidEntries} paid</span>
                              <span className="unpaid-count">{unpaidEntries} unpaid</span>
                            </div>
                          </div>
                        </div>
                        <div className="entries-list">
                          {g.entries.slice(0, 2).map((it) => (
                            <div key={it.id} className="entry-row">
                              <div className="entry-date">{formatDateDisplay(it.date)}</div>
                              <div className="entry-product">{it.qty} x {PRODUCTS.find((p) => p.id === it.productId).name}</div>
                              <div className="entry-amount">₹{it.qty * it.rate}</div>
                              <div className={`settled-status ${it.settled ? 'paid' : 'unpaid'}`}>
                                {it.settled ? "PAID" : "UNPAID"}
                              </div>
                            </div>
                          ))}
                          {g.entries.length > 3 && (
                            <div className="more-entries">+ {g.entries.length - 3} more entries</div>
                          )}
                        </div>
                      </div>
                      <div className="entry-actions">
                        <div className="customer-total">₹{sum}</div>
                        <div className="action-buttons">
                          <button className="btn btn-view" onClick={() => setListCustomer(g.name)}>View</button>
                          <button className="btn btn-export-customer" onClick={() => exportTXT(g.entries)}>Export</button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {listCustomer && (
          <div className="modal-overlay" onClick={() => setListCustomer(null)}>
            <div
              className="modal-content"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 className="modal-customer-name">Customer: {listCustomer}</h3>
                <button className="close-btn" onClick={() => setListCustomer(null)}>×</button>
              </div>

              <div className="modal-body">
                {customerSummary(listCustomer).all.map((e) => (
                  <div key={e.id} className="modal-entry">
                    <div className="modal-entry-content">
                      <div className="modal-entry-header">
                        <div className="modal-entry-date">{formatDateDisplay(e.date)}</div>
                        <div className="modal-entry-product">{e.qty} × {PRODUCTS.find((p) => p.id === e.productId).name}</div>
                      </div>
                      <div className="modal-entry-note">Note: {e.note}</div>
                    </div>
                    <div className="modal-entry-right">
                      <div className="modal-entry-amount">₹{e.qty * e.rate}</div>
                      <div className="modal-entry-actions">
                        <button className={`btn ${e.settled ? 'btn-unpaid' : 'btn-paid'}`} onClick={() => toggleSettle(e.id)}>
                          {e.settled ? "Mark Unpaid" : "Mark Paid"}
                        </button>
                        <button className="btn btn-delete" onClick={() => deleteEntry(e.id)}>
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                ))}

                <div className="modal-footer">
                  <div className="modal-total">
                    Total Amount: ₹{customerSummary(listCustomer).totalAmt}
                  </div>
                  <button 
                    className="btn btn-reset-all-customer" 
                    onClick={() => resetCustomerData(listCustomer)}
                  >
                    Reset All Entries for {listCustomer}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <footer className="footer-note">Tip: Use Chrome/Edge for voice recognition. Microphone permission required.</footer>
      </div>
    </div>
  );
}
