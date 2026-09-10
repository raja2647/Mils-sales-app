
import React, { useState, useEffect, useRef } from "react";
import "./App.css";
import { isSupabaseConfigured, supabase } from "./supabaseClient";

const STORAGE_KEY = "milkSalesData:v1";

const PRODUCTS = [
  { id: "p1", name: "Half litre", volume: "500ml", rate: 23, keywords: ["half litre", "half-liter", "half liter", "type a", "delite", "milk a", "packet a", "23 rupees", "23"] },
  { id: "p2", name: "Premium", volume: "500ml", rate: 29, keywords: ["premium", "premium milk", "gold", "gold milk", "type b", "milk b", "packet b", "perusu", "29 rupees", "29"] },
  { id: "p3", name: "200ml (Small)", volume: "200ml", rate: 11, keywords: ["200ml", "200 ml", "200 millilitre", "200 milliliter", "small packet", "small", "kutty", "kutti", "11 rupees", "11"] },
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

function entryToRow(entry) {
  return {
    id: entry.id,
    customer_name: entry.name,
    product_id: entry.productId,
    quantity: entry.qty,
    rate: entry.rate,
    paid_amount: entry.paidAmount || 0,
    sale_date: entry.date,
    note: entry.note || null,
    auto: Boolean(entry.auto),
    settled: Boolean(entry.settled),
  };
}

function rowToEntry(row) {
  return {
    id: row.id,
    name: row.customer_name,
    productId: row.product_id,
    qty: row.quantity,
    rate: Number(row.rate),
    paidAmount: Number(row.paid_amount || 0),
    date: row.sale_date,
    note: row.note || "",
    auto: Boolean(row.auto),
    settled: Boolean(row.settled),
  };
}

function parseVoiceText(text) {
  const txt = text.toLowerCase();
  const product = PRODUCTS
    .map((candidate) => ({
      product: candidate,
      score: Math.max(...candidate.keywords
        .filter((keyword) => txt.includes(keyword))
        .map((keyword) => keyword.length), 0),
    }))
    .sort((a, b) => b.score - a.score)[0];
  const detectedProduct = product?.score > 0 ? product.product : null;

  let qty = 1;
  const quantityMatch = txt.match(/\b(\d+)\b/g)?.find((value) => !["11", "23", "29", "200", "500"].includes(value));
  if (quantityMatch) qty = parseInt(quantityMatch, 10);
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
    product: detectedProduct ? detectedProduct.id : null,
    productDetectedName: detectedProduct ? detectedProduct.name : null,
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

function getEntryAmount(entry) {
  return entry.qty * entry.rate;
}

function getEntryPaidAmount(entry) {
  if (entry.paidAmount !== undefined) return Number(entry.paidAmount) || 0;
  return entry.settled ? getEntryAmount(entry) : 0;
}

function getEntryDue(entry) {
  const total = getEntryAmount(entry);
  const paid = getEntryPaidAmount(entry);
  return Math.max(0, total - paid);
}

export default function MilkSalesVoiceApp() {
  const [data, setData] = useState(loadData());
  const [filterRange, setFilterRange] = useState("day");
  const [listCustomer, setListCustomer] = useState(null);
  const [paymentCustomer, setPaymentCustomer] = useState(null);
  const [paymentInput, setPaymentInput] = useState("");
  const [editingEntryId, setEditingEntryId] = useState(null);
  const [editingName, setEditingName] = useState("");
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const [authSession, setAuthSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(supabase));
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [authError, setAuthError] = useState("");

  const recognitionRef = useRef(null);
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("Ready");
  const [lastAutoEntry, setLastAutoEntry] = useState(null);
  const [lastTranscript, setLastTranscript] = useState("");
  const remoteDataLoadedRef = useRef(!isSupabaseConfigured);

  useEffect(() => {
    if (!supabase) return undefined;

    let active = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      setAuthSession(session);
      setAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthSession(session);
      setAuthLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadRemoteData() {
      if (!supabase || authLoading || !authSession) return;

      const { data: rows, error } = await supabase
        .from("sales_entries")
        .select("*")
        .order("sale_date", { ascending: false });

      if (cancelled) return;
      if (error) {
        console.error("Supabase load failed", error);
        remoteDataLoadedRef.current = true;
        return;
      }

      setData({ entries: rows.map(rowToEntry) });
      remoteDataLoadedRef.current = true;
    }

    loadRemoteData();
    return () => {
      cancelled = true;
    };
  }, [authLoading, authSession]);

  useEffect(() => {
    saveData(data);
    if (!supabase || !remoteDataLoadedRef.current) return;

    async function saveRemoteData() {
      const { error } = await supabase
        .from("sales_entries")
        .upsert(data.entries.map(entryToRow), { onConflict: "id" });

      if (error) console.error("Supabase save failed", error);
    }

    saveRemoteData();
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
      setVoiceStatus("Speech recognition is unavailable. Use Chrome or Edge.");
      return;
    }
    const r = new SpeechRecognition();
    r.lang = "en-IN";
    r.interimResults = false;
    r.continuous = false;

    r.onstart = () => {
      setListening(true);
      setVoiceStatus("Listening...");
    };

    r.onresult = (ev) => {
      const transcript = Array.from(ev.results)
        .map((res) => res[0].transcript)
        .join(" ")
        .trim();

      if (!transcript) return;

      setLastTranscript(transcript);
      setVoiceStatus("Voice captured");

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
        paidAmount: 0,
      };
      addEntry(entry, { auto: true });
    };

    r.onerror = (ev) => {
      console.error("Speech error", ev);
      const errorText = {
        "not-allowed": "Microphone permission blocked. Allow mic access in the browser and try again.",
        "service-not-allowed": "Microphone service unavailable. Use Chrome or Edge with a working mic.",
        "no-speech": "No voice was detected. Try speaking clearly and closer to the mic.",
        "audio-capture": "Microphone could not be accessed. Check your device input settings.",
        "network": "Online speech recognition is unavailable. Check your internet connection, VPN, or browser network access, then try again.",
        "aborted": "Voice capture was stopped. Press Start Voice to try again.",
      }[ev.error] || `Voice recognition error: ${ev.error}`;

      setVoiceStatus(errorText);
      setListening(false);
    };

    r.onend = () => {
      setListening(false);
      setVoiceStatus((currentStatus) => (
        currentStatus === "Listening..." || currentStatus === "Requesting microphone..."
          ? "Ready"
          : currentStatus
      ));
    };

    recognitionRef.current = r;
  }, []);

  async function startListening() {
    if (!recognitionRef.current) {
      setVoiceStatus("Speech recognition is unavailable. Use Chrome or Edge.");
      return;
    }

    if (listening) {
      recognitionRef.current.stop();
      return;
    }

    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      }
      recognitionRef.current.start();
      setVoiceStatus("Listening... Speak now.");
    } catch (e) {
      console.error(e);
      setVoiceStatus("Microphone permission denied or unavailable. Allow mic access, then try again.");
      setListening(false);
    }
  }

  function stopListening() {
    if (recognitionRef.current) recognitionRef.current.stop();
    setListening(false);
    setVoiceStatus("Stopped");
  }

  async function signIn(event) {
    event.preventDefault();
    setAuthError("");
    const { error } = await supabase.auth.signInWithPassword({
      email: authEmail.trim(),
      password: authPassword,
    });
    if (error) setAuthError(error.message);
  }

  async function signOut() {
    await supabase.auth.signOut();
    setData({ entries: [] });
    remoteDataLoadedRef.current = false;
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
    if (supabase) {
      supabase.from("sales_entries").delete().eq("id", lastAutoEntry.id)
        .then(({ error }) => error && console.error("Supabase delete failed", error));
    }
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
      paidAmount: 0,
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
      if (supabase) {
        supabase.from("sales_entries").delete().neq("id", "")
          .then(({ error }) => error && console.error("Supabase reset failed", error));
      }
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
      if (supabase) {
        supabase.from("sales_entries").delete().eq("customer_name", customerName)
          .then(({ error }) => error && console.error("Supabase customer reset failed", error));
      }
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
    const purchasedTotal = all.reduce((s, it) => s + getEntryAmount(it), 0);
    const paidTotal = all.reduce((s, it) => s + getEntryPaidAmount(it), 0);
    const totalAmt = all.reduce((s, it) => s + getEntryDue(it), 0);
    return { all, purchasedTotal, paidTotal, totalAmt };
  }

  function openCustomerPayment(customerName) {
    setPaymentCustomer(customerName);
    setPaymentInput("");
  }

  function closePaymentDialog() {
    setPaymentCustomer(null);
    setPaymentInput("");
  }

  function savePayment() {
    if (!paymentCustomer) return;

    const enteredAmount = Number(paymentInput);
    if (!Number.isFinite(enteredAmount) || enteredAmount < 0) return;

    setData((d) => {
      let remainingPayment = enteredAmount;
      return {
        ...d,
        entries: d.entries.map((entry) => {
          if (entry.name.toLowerCase() !== paymentCustomer.toLowerCase()) return entry;

          const due = getEntryDue(entry);
          const applied = Math.min(remainingPayment, due);
          remainingPayment -= applied;
          const nextPaid = getEntryPaidAmount(entry) + applied;

          return {
            ...entry,
            paidAmount: nextPaid,
            settled: nextPaid >= getEntryAmount(entry),
          };
        }),
      };
    });
    closePaymentDialog();
  }

  function exportCSV(filteredEntries) {
    const headers = ["id", "date", "name", "product", "qty", "rate", "purchasedAmount", "paidAmount", "balanceDue", "note", "settled"];
    const rows = filteredEntries.map((e) => {
      const product = PRODUCTS.find((p) => p.id === e.productId)?.name || e.productId;
      const purchased = getEntryAmount(e);
      const paid = getEntryPaidAmount(e);
      const due = getEntryDue(e);
      return [e.id, e.date, e.name, product, e.qty, e.rate, purchased, paid, due, e.note, e.settled ? "yes" : "no"].join(",");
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
        const purchased = getEntryAmount(entry);
        const paid = getEntryPaidAmount(entry);
        const amount = getEntryDue(entry);
        const settled = entry.settled ? "PAID" : "UNPAID";
        textContent += `${formatDateDisplay(entry.date)} | ${entry.qty} x ${product} | Bought ₹${purchased} | Paid ₹${paid} | Due ₹${amount} | ${settled}\n`;
      });
      
      const total = customer.entries.reduce((sum, entry) => sum + getEntryDue(entry), 0);
      textContent += `TOTAL: ₹${total}\n\n`;
    });

    const overallTotal = filteredEntries.reduce((sum, entry) => sum + getEntryDue(entry), 0);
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
    if (supabase) {
      supabase.from("sales_entries").delete().eq("id", id)
        .then(({ error }) => error && console.error("Supabase delete failed", error));
    }
  }

  function startEditingName(entry) {
    setEditingEntryId(entry.id);
    setEditingName(entry.name);
  }

  function cancelEditingName() {
    setEditingEntryId(null);
    setEditingName("");
  }

  function saveEditedName(entryId) {
    const nextName = capitalizeWords(editingName.trim());
    if (!nextName) return;

    setData((d) => ({
      ...d,
      entries: d.entries.map((entry) => (
        entry.id === entryId ? { ...entry, name: nextName } : entry
      )),
    }));
    setListCustomer(nextName);
    cancelEditingName();
  }

  if (supabase && authLoading) {
    return <div className="auth-loading">Loading secure dashboard...</div>;
  }

  if (supabase && !authSession) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="auth-mark">AM</div>
          <span className="auth-eyebrow">ANBU MILK SALES</span>
          <h1>Welcome back</h1>
          <p>Sign in to manage your shared milk sales dashboard.</p>
          <form className="auth-form" onSubmit={signIn}>
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              type="email"
              value={authEmail}
              onChange={(event) => setAuthEmail(event.target.value)}
              autoComplete="email"
              required
            />
            <label htmlFor="auth-password">Password</label>
            <div className="password-field">
              <input
                id="auth-password"
                type={showAuthPassword ? "text" : "password"}
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
              <button
                className="password-toggle"
                type="button"
                onClick={() => setShowAuthPassword((visible) => !visible)}
                aria-label={showAuthPassword ? "Hide password" : "Show password"}
                title={showAuthPassword ? "Hide password" : "Show password"}
              >
                {showAuthPassword ? (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 3l18 18" />
                    <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                    <path d="M9.9 4.2A10.7 10.7 0 0 1 12 4c5.2 0 8.8 4 10 8a12.8 12.8 0 0 1-3.1 5.1" />
                    <path d="M6.1 6.1C3.9 7.6 2.5 10 2 12c1.2 4 4.8 8 10 8 1.2 0 2.3-.2 3.3-.6" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
            {authError && <div className="auth-error">{authError}</div>}
            <button className="btn btn-add auth-submit" type="submit">Sign in</button>
          </form>
        </section>
      </main>
    );
  }

  const filteredEntries = getEntriesForDateRange(filterRange);
  const dashboardEntries = filteredEntries.filter((entry) => getEntryDue(entry) > 0);

  const groupedByCustomer = dashboardEntries.reduce((acc, e) => {
    const k = e.name || "Unknown";
    if (!acc[k]) acc[k] = { name: k, entries: [] };
    acc[k].entries.push(e);
    return acc;
  }, {});

  const overallTotal = filteredEntries.reduce((s, e) => s + getEntryDue(e), 0);

  return (
    <div className="app-container">
      <div className="main-card">
        <header className="header">
          <div>
            <h1>ANBU MILK SALES</h1>
            <div className="subtitle">Shared workspace • Supabase connected</div>
          </div>
          <button className="btn btn-signout" onClick={signOut}>Sign out</button>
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

              <div className="transcript" style={{ marginTop: 0 }}>
                <strong>Status:</strong> {voiceStatus}
              </div>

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
                  const sum = g.entries.reduce((s, it) => s + getEntryDue(it), 0);
                  
                  return (
                    <div key={g.name} className="entry-card">
                      <div className="entry-content">
                        <div className="customer-header">
                          <div className="customer-name">{g.name}</div>
                          <div className="customer-stats">
                            <div className="total-entries">{g.entries.length} outstanding</div>
                            <div className="payment-status">
                              <span className="unpaid-count">Payment pending</span>
                            </div>
                          </div>
                        </div>
                        <div className="entries-list">
                          {g.entries.slice(0, 2).map((it) => (
                            <div key={it.id} className="entry-row">
                              <div className="entry-date">{formatDateDisplay(it.date)}</div>
                              <div className="entry-product">{it.qty} x {PRODUCTS.find((p) => p.id === it.productId).name}</div>
                              <div className="entry-amount">₹{getEntryDue(it)}</div>
                              <div className={`settled-status ${getEntryDue(it) <= 0 ? 'paid' : 'unpaid'}`}>
                                {getEntryDue(it) <= 0 ? "PAID" : "UNPAID"}
                              </div>
                            </div>
                          ))}
                          {g.entries.length > 3 && (
                            <div className="more-entries">+ {g.entries.length - 3} more entries</div>
                          )}
                        </div>
                      </div>
                      <div className="entry-actions">
                        <div className="customer-total">
                          <span className="total-label">Balance due</span>
                          <span>₹{sum}</span>
                        </div>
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
                      {editingEntryId === e.id ? (
                        <div className="name-edit-row">
                          <input
                            className="name-edit-input"
                            value={editingName}
                            onChange={(event) => setEditingName(event.target.value)}
                            autoFocus
                            aria-label="Edit customer name"
                          />
                          <button className="btn btn-paid" onClick={() => saveEditedName(e.id)}>Save</button>
                          <button className="btn btn-reset-form" onClick={cancelEditingName}>Cancel</button>
                        </div>
                      ) : (
                        <div className="modal-entry-name">Customer: {e.name}</div>
                      )}
                      <div className="modal-entry-header">
                        <div className="modal-entry-date">{formatDateDisplay(e.date)}</div>
                        <div className="modal-entry-product">{e.qty} × {PRODUCTS.find((p) => p.id === e.productId).name}</div>
                      </div>
                      <div className="modal-entry-note">Note: {e.note}</div>
                    </div>
                    <div className="modal-entry-right">
                      <div className="modal-entry-amount">
                        <span className="amount-line">Bought: ₹{getEntryAmount(e)}</span>
                        <span className="amount-line paid-line">Paid: ₹{getEntryPaidAmount(e)}</span>
                        <strong>Due: ₹{getEntryDue(e)}</strong>
                      </div>
                      <div className="modal-entry-actions">
                        <button className="btn btn-view" onClick={() => startEditingName(e)}>
                          Edit Name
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
                    <span>Purchased: ₹{customerSummary(listCustomer).purchasedTotal}</span>
                    <span className="paid-line">Paid: ₹{customerSummary(listCustomer).paidTotal}</span>
                    <strong>Balance due: ₹{customerSummary(listCustomer).totalAmt}</strong>
                  </div>
                  <div className="modal-footer-actions">
                    <button
                      className="btn btn-paid"
                      onClick={() => openCustomerPayment(listCustomer)}
                      disabled={customerSummary(listCustomer).totalAmt <= 0}
                    >
                      Record Payment
                    </button>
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
          </div>
        )}

        {paymentCustomer && (
          <div className="modal-overlay" onClick={closePaymentDialog}>
            <div className="payment-dialog" onClick={(e) => e.stopPropagation()}>
              <div className="payment-dialog-header">
                <div>
                  <span className="dialog-eyebrow">Payment update</span>
                  <h3>{paymentCustomer}</h3>
                </div>
                <button className="close-btn" onClick={closePaymentDialog}>×</button>
              </div>
              <div className="payment-breakdown">
                <span>Purchased: ₹{customerSummary(paymentCustomer).purchasedTotal}</span>
                <span>Already paid: ₹{customerSummary(paymentCustomer).paidTotal}</span>
                <strong>Balance due: ₹{customerSummary(paymentCustomer).totalAmt}</strong>
              </div>
              <label className="payment-label" htmlFor="payment-amount">
                Amount received now
              </label>
              <input
                id="payment-amount"
                className="payment-input"
                type="number"
                min="0"
                max={customerSummary(paymentCustomer).totalAmt}
                value={paymentInput}
                onChange={(e) => setPaymentInput(e.target.value)}
                autoFocus
              />
              <div className="payment-dialog-actions">
                <button className="btn btn-reset-form" onClick={closePaymentDialog}>Cancel</button>
                <button className="btn btn-paid" onClick={savePayment}>Save Payment</button>
              </div>
            </div>
          </div>
        )}

        <footer className="footer-note">Tip: Use Chrome/Edge for voice recognition. Microphone permission required.</footer>
      </div>
    </div>
  );
}
