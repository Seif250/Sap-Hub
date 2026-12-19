// ============================================================================
// SAP Student Sales Copilot — Secondary Screens & Modals
// (PricingPanel, PricingScreen, MappingScreen, SettingsModal)
// ============================================================================
(function (global) {
  const React = global.React;
  const { useState, useEffect, useMemo } = React;
  const { html, Icon, egp, fmtDate, bookingDates, bookingStatusTone, isConsultation, isWaitlistBooking, breakdown } = global.UIKit;
  const KB = global.BCKnowledgeBase;
  const SAPC = global.SAPClient;
  const Svc = global.SapService;
  const BANKS = KB.PRICING.supportedBanks || [];

  const Pill = ({ tone = "gray", children, icon }) =>
    html`<span className=${`pill pill-${tone}`}>${icon && html`<${Icon} name=${icon} size=${12} strokeWidth=${2.4} />`}${children}</span>`;

  // ==========================================================================
  // Pricing & Enrollment
  // ==========================================================================
  function Toggle({ checked, onChange, label, hint, disabled, eligible }) {
    return html`<label className=${`flex items-center gap-2 text-[12px] ${disabled ? "opacity-50" : "cursor-pointer"}`} title=${hint || ""}>
      <input type="checkbox" className="accent-[#0b4fd1]" checked=${checked} disabled=${disabled} onChange=${(e) => onChange(e.target.checked)} />
      <span>${label}</span>
      ${eligible !== undefined && html`<span className=${`pill ${eligible ? "pill-green" : "pill-gray"} !text-[10.5px] !py-0`}>${eligible ? "Eligible" : "Not eligible"}</span>`}
    </label>`;
  }

  function PricingPanel({ p, m, compact }) {
    const q = p.q;
    if (!q) return html`<div className="card p-6 text-center muted">Enter a valid date of birth to calculate pricing.</div>`;
    const rows = breakdown(q, { terms: p.terms });
    const course = KB.ADULT_COURSES.find((c) => c.id === p.adultCourseId) || KB.ADULT_COURSES[1];
    const rate = (k) => KB.PRICING[k] * 100;
    const planTotal = p.plan === "12" ? q.total12M : q.total6M;
    const planMonthly = p.plan === "12" ? q.monthly12M : q.monthly6M;
    const planInterest = p.plan === "12" ? q.admin12M : q.admin6M;

    return html`<div className="space-y-2.5">
      ${m && m.hasPrebookedPT ? html`
        <div className="rounded-[10px] p-2.5 flex items-center justify-between text-[12px] border bg-amber-50 border-amber-300 text-amber-950">
          <div className="flex items-center gap-2">
            <${Icon} name="alert" size=${16} className="text-amber-600 shrink-0" />
            <span><b>Placement Test Pending Payment (200 EGP):</b> the student has prebooked a placement test. Payment must be completed, and the English level will be determined after taking the test. Prices below are indicative.</span>
          </div>
          <span className="pill pill-amber shrink-0 font-bold">Unpaid PT (200 EGP)</span>
        </div>
      ` : m && !m.isEarlyYears && !m.hasPrebookedPT && m.isNoLevel ? html`
        <div className="rounded-[10px] p-2.5 flex items-center justify-between text-[12px] border" style=${{ background: "var(--amber-50)", borderColor: "#fed7aa", color: "#9a3412" }}>
          <div className="flex items-center gap-2">
            <${Icon} name="alert" size=${16} className="text-amber-600 shrink-0" />
            <span><b>Enrolment notice:</b> the student is recorded as No Level (did not pass) and must retake the placement test (200 EGP) before the course booking can be confirmed. Prices below are indicative for the next stage.</span>
          </div>
          <span className="pill pill-amber shrink-0">Retest first</span>
        </div>
      ` : null}
      <div className="card p-4 grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-4">
      <div className="min-w-0">
        <div className="flex items-center justify-between mb-2">
          <div className="font-semibold flex items-center gap-2"><${Icon} name="coins" className="muted" />${q.courseTitle}</div>
          <span className="muted text-[11.5px]">${q.packageSubtitle}</span>
        </div>

        ${p.isAdult
        ? html`<div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">${KB.ADULT_COURSES.map((c) => html`<button key=${c.id} className=${`seg ${p.adultCourseId === c.id ? "active" : ""}`}
                onClick=${() => { p.setAdultCourseId(c.id); if (!c.packages.some((x) => x.credits === p.credits)) p.setCredits(c.packages[c.packages.length - 1].credits); }}>${c.code}</button>`)}</div>
              <div className="grid grid-cols-4 gap-1.5">${course.packages.map((pk) => html`<button key=${pk.id} className=${`seg ${p.credits === pk.credits ? "active" : ""}`} onClick=${() => p.setCredits(pk.credits)}>
                <div>${pk.credits} Credits</div><div className="muted text-[10.5px] num">${egp(pk.price)}</div></button>`)}</div>
            </div>`
        : html`<div className="grid grid-cols-4 gap-1.5">${[1, 2, 3, 4].map((t) => {
          const r = KB.PRICING.bundleDiscounts[t] || 0;
          return html`<button key=${t} className=${`seg ${p.terms === t ? "active" : ""}`} onClick=${() => p.setTerms(t)}>
                <div>${t === 4 ? "Full Year" : `${t} Term${t > 1 ? "s" : ""}`}</div>
                <div className=${`text-[10.5px] ${r ? "text-green-700 font-semibold" : "muted"}`}>${r ? `−${r * 100}%` : "No bundle"}</div></button>`;
        })}</div>`}

        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5">
          <${Toggle} label=${`Placement test (+${egp(KB.PRICING.placementTestFee)})`} checked=${p.includePT} onChange=${p.setIncludePT}
            hint=${m ? m.pt.detail : ""} />
          ${p.isAdult
        ? html`<${Toggle} label="Re-registration 10%" checked=${p.reReg} onChange=${p.setReReg} eligible=${m ? m.reReg.eligible : undefined} hint=${m ? m.reReg.reason : ""} />`
        : html`<${Toggle} label="Sibling 10%" checked=${p.sibling} onChange=${p.setSibling} eligible=${m ? m.sibling.eligible : undefined} hint=${m ? m.sibling.reason : ""} />`}
        </div>

        <div className="mt-2.5 rounded-[10px] p-3 grid grid-cols-[1fr_auto] gap-x-4 text-[12.5px]" style=${{ background: "var(--surface)" }}>
          <div className="space-y-1">
            <div className="flex justify-between"><span className="muted">Base price</span><span className="num">${egp(q.baseTuition + (q.varioDeduction || 0))}</span></div>
            ${rows.length ? rows.map((r) => html`<div key=${r.label} className="flex justify-between text-green-700"><span>${r.label}</span><span className="num">−${egp(r.amount)}</span></div>`)
        : html`<div className="flex justify-between muted"><span>Discounts</span><span>None applied</span></div>`}
            ${q.ptFee > 0 && html`<div className="flex justify-between"><span className="muted">Placement test</span><span className="num">+${egp(q.ptFee)}</span></div>`}
            ${q.debtAmount > 0 && html`<div className="flex justify-between text-red-700 font-semibold"><span>Previous balance (debt)</span><span className="num">+${egp(q.debtAmount)}</span></div>`}
            ${q.creditAmount > 0 && html`<div className="flex justify-between text-blue-700 font-semibold"><span>Available credit</span><span className="num">−${egp(q.creditAmount)}</span></div>`}
          </div>
          <div className="pl-4 border-l flex flex-col justify-center text-right" style=${{ borderColor: "var(--line)" }}>
            <div className="label">Final net total</div>
            <div className="text-[22px] font-bold num leading-tight" style=${{ color: "var(--bc-navy)" }}>${egp(q.totalCash)}</div>
            ${q.debtAmount > 0 && html`<div className="text-red-700 font-semibold text-[11px] num">Includes +${egp(q.debtAmount)} debt</div>`}
            ${q.creditAmount > 0 && html`<div className="text-blue-700 font-semibold text-[11px] num">Includes −${egp(q.creditAmount)} credit</div>`}
            ${q.discountAmount > 0 && html`<div className="text-green-700 font-semibold text-[12px] num">You save ${egp(q.discountAmount)}</div>`}
          </div>
        </div>
      </div>

      <div className="min-w-0 border-t pt-3 lg:border-t-0 lg:pt-0 lg:border-l lg:pl-4 flex flex-col" style=${{ borderColor: "var(--line)" }}>
        <div className="font-semibold flex items-center gap-2 mb-2"><${Icon} name="card" className="muted" />Installments (Credit Card)</div>
        ${q.installmentEligible
        ? html`<div className="space-y-1.5">
              ${[["6", rate("installment6MRate"), q.monthly6M, q.total6M], ["12", rate("installment12MRate"), q.monthly12M, q.total12M]].map(([k, r, mo, tot]) => html`
                <label key=${k} className=${`seg flex items-center gap-2.5 !px-3 !py-2 text-left ${p.plan === k ? "active" : ""}`}>
                  <input type="radio" name="plan" className="accent-[#0b4fd1]" checked=${p.plan === k} onChange=${() => p.setPlan(k)} />
                  <div className="flex-1"><div className="text-[12px]"><b>${k} Months</b> <span className="muted">(${r}% interest)</span></div>
                    <div className="font-semibold num" style=${{ color: "var(--bc-blue)" }}>${egp(mo)} / month</div></div>
                  <div className="text-right"><div className="label">Total</div><div className="num font-semibold">${egp(tot)}</div></div>
                </label>`)}
              <div className="text-[11.5px] muted flex justify-between px-1"><span>Interest on ${p.plan}M</span><span className="num">${egp(planInterest)}</span></div>
              ${BANKS.length
            ? html`<select className="input !h-8 text-[12px]" value=${p.bank} onChange=${(e) => p.setBank(e.target.value)}>
                    <option value="">Select bank…</option>${BANKS.map((b) => html`<option key=${b}>${b}</option>`)}</select>`
            : html`<div className="text-[11px] muted flex items-center gap-1"><${Icon} name="info" size=${12} />Supported bank list is not configured.</div>`}
            </div>`
        : html`<div className="rounded-[10px] p-3 text-[12px]" style=${{ background: "var(--amber-50)", color: "var(--amber)" }}>
              <div className="font-semibold mb-0.5">Not eligible for installments</div>${q.installmentReason}</div>`}
        ${!compact && q.installmentEligible && html`<div className="mt-auto pt-2 text-[11px] muted">Selected: ${egp(planMonthly)} × ${p.plan} = ${egp(planTotal)}</div>`}
      </div>
    </div>
  </div>`;
  }


  // ==========================================================================
  // Pricing Screen (Standalone or for selected student)
  // ==========================================================================
  function PricingScreen({ model, current, pricing, onBackToLookup }) {
    const p = pricing;
    return html`<div className="space-y-3">
      <${PageTitle} title="Pricing & Installment Plans" sub="Calculate tuition fees, package bundles, credit card installment plans, and student balance">
        ${current && current.profile && html`
          <button type="button" className="btn !h-8 !px-3 text-[12px] flex items-center gap-1.5 font-semibold" onClick=${onBackToLookup}>
            <${Icon} name="chevRight" size=${14} className="rotate-180" /> Back to Student Lookup
          </button>
        `}
      </${PageTitle}>

      ${current && current.profile ? html`
        <div className="card p-3 bg-gradient-to-r from-blue-50/80 via-white to-slate-50 border flex items-center justify-between flex-wrap gap-2" style=${{ borderColor: "#cbdcf8" }}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-800 grid place-items-center">
              <${Icon} name="user" size=${20} />
            </div>
            <div>
              <div className="font-bold text-[14.5px] text-slate-800 flex items-center gap-2">
                <span>${SAPC.formatStudentName(current.profile.fullName) || current.profile.fullName}</span>
                <span className="pill pill-blue !text-[11px] font-mono">ID ${current.profile.studentId}</span>
                ${model && model.status && html`<span className=${`pill pill-${model.status.tone} !text-[10.5px]`}>${model.status.label}</span>`}
              </div>
              <div className="text-[12px] muted flex items-center gap-3 mt-0.5 flex-wrap">
                <span>Level: <b className="text-slate-800">${model ? model.level : current.profile.level || "—"}</b></span>
                <span>Academic Age: <b>${model && model.age ? `${model.age.academicYears || model.age.years} years` : "—"}</b></span>
                <span>Centre: <b>${current.profile.teachingCentre || "—"}</b></span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            ${model && model.balance && html`
              <span className=${`pill ${model.balance.isCredit ? "pill-blue" : model.balance.isDebt ? "pill-red" : "pill-green"} font-semibold text-[11.5px]`}>
                Account Balance: ${model.balance.formatted}
              </span>
            `}
            <button type="button" className="btn btn-primary !h-8 !px-3 text-[12px] flex items-center gap-1.5" onClick=${onBackToLookup}>
              <${Icon} name="home" size=${13} /> View Student Bookings & Notes
            </button>
          </div>
        </div>
      ` : html`
        <div className="card p-3.5 border flex items-center justify-between bg-blue-50/50 flex-wrap gap-2" style=${{ borderColor: "#cbdcf8" }}>
          <div className="flex items-center gap-2.5">
            <${Icon} name="info" size=${17} className="text-blue-600 shrink-0" />
            <span className="text-[12.5px] text-slate-700">
              No student is currently selected. Showing standard tuition and installment pricing.
              Select an age group below, or look up a student to apply their specific level, discounts, and SAP account balance.
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            ${[
          ["primary", "Primary Plus (Age 6-10)"],
          ["secondary", "Secondary Plus (Age 11-17)"],
          ["adult", "Adults (18+)"],
        ].map(([id, label]) => html`
              <button
                key=${id}
                type="button"
                className=${`seg !py-1 !px-2.5 text-[11.5px] ${p.fallbackAgeGroup === id ? "active" : ""}`}
                onClick=${() => p.setFallbackAgeGroup(id)}
              >
                ${label}
              </button>
            `)}
          </div>
        </div>
      `}

      <${PricingPanel} p=${p} m=${model} />
    </div>`;
  }

  const PageTitle = ({ title, sub, children }) => html`<div className="flex items-end justify-between mb-3"><div><h1 className="text-[16px] font-semibold" style=${{ color: "var(--bc-navy)" }}>${title}</h1><div className="muted text-[12px]">${sub}</div></div>${children}</div>`;

  function MappingScreen({ model, current }) {
    const [subTab, setSubTab] = useState("chart"); // 'chart' | 'summer'
    const [q, setQ] = useState("");
    const profile = (current && current.profile) || (model && model.profile) || null;
    const studentName = profile ? (profile.fullName || `${profile.firstName || ""} ${profile.lastName || ""}`.trim()) : "";
    const matchedLevel = model && model.analysis && model.analysis.levelInfo && model.analysis.levelInfo.matchedLevelObj;
    const list = KB.YL_LEVELS.filter((l) => `${l.name} ${l.ageGroupName} ${l.summerMapping}`.toLowerCase().includes(q.toLowerCase()));
    const chart = KB.BC_LEVEL_PROGRESSION_CHART || [];

    return html`<div>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="text-[17px] font-bold tracking-tight" style=${{ color: "var(--bc-navy)" }}>Course & Progression Mapping</h1>
          <p className="text-[12px] muted">British Council English Language Level Progression Chart & Summer Equivalents</p>
        </div>
        <div className="flex items-center gap-1.5 p-1 rounded-[8px] border bg-slate-100" style=${{ borderColor: "var(--line)" }}>
          <button
            type="button"
            className=${`btn !h-7 !px-3 text-[12px] font-semibold ${subTab === "chart" ? "btn-primary shadow-sm" : "btn-ghost text-slate-600"}`}
            onClick=${() => setSubTab("chart")}
          >
            Level Progression Chart
          </button>
          <button
            type="button"
            className=${`btn !h-7 !px-3 text-[12px] font-semibold ${subTab === "summer" ? "btn-primary shadow-sm" : "btn-ghost text-slate-600"}`}
            onClick=${() => setSubTab("summer")}
          >
            Winter ⇄ Summer Equivalents
          </button>
        </div>
      </div>

      ${profile && html`
        <div className="card p-3 mb-4 flex items-center justify-between gap-3 text-[12px] border-l-4" style=${{ borderLeftColor: "var(--bc-blue)" }}>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="muted font-semibold">Loaded Student:</span>
            <b className="text-[13px]">${studentName}</b>
            <span className="pill pill-blue !text-[11px]">${model && model.age ? `${model.age.academicYears}y (${model.age.stageCategory})` : ""}</span>
            <span className="muted">·</span>
            <span className="muted">Level:</span>
            <b className="text-[13px]">${model ? model.level : "—"}</b>
            ${model && model.progression && model.progression.ageTransition && html`
              <span className="pill pill-amber font-bold !text-[11px]">
                🎂 Age Shift: Now in ${model.progression.ageTransition.targetStageName} → Recommended: ${model.progression.recommendedBookingLevel}
              </span>
            `}
          </div>
          ${model && model.progression && html`
            <span className="pill pill-green font-bold !text-[11.5px]">
              Next to Book: ${model.progression.recommendedBookingLevel} (${model.progression.recommendedTermToBook})
            </span>
          `}
        </div>
      `}

      ${subTab === "chart" && html`
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-[15px] font-bold text-slate-900">British Council English Language Level Progression Chart</h2>
              <p className="text-[11.5px] muted">Mapping of Age Progression vs. CEFR Levels & Age Category Transitions</p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-medium flex-wrap">
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-400"></span>Upper Secondary (15–17y)</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-purple-400"></span>Lower Secondary (12–14y)</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-green-500"></span>Upper Primary (9–11y)</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-sky-400"></span>Lower Primary (6–8y)</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-cyan-400"></span>Early Years (4–5y)</span>
            </div>
          </div>

          <div className="overflow-auto scroll-thin border rounded-[10px]" style=${{ borderColor: "var(--line)" }}>
            <table className="w-full text-center text-[12px] border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b text-slate-700" style=${{ borderColor: "var(--line)" }}>
                  <th rowSpan="2" className="p-2.5 font-bold border-r w-[120px]" style=${{ borderColor: "var(--line)" }}>
                    <div className="text-[10.5px] uppercase tracking-wider text-slate-500">Progression</div>
                    <div className="text-[13px]">Age</div>
                  </th>
                  <th colSpan="6" className="p-2 font-bold uppercase tracking-wider text-[12px] bg-slate-200/70 border-b" style=${{ borderColor: "var(--line)" }}>
                    CEFR Levels Or Equivalent
                  </th>
                </tr>
                <tr className="bg-slate-100/80 border-b text-slate-700 font-bold" style=${{ borderColor: "var(--line)" }}>
                  <th className="p-2 border-r" style=${{ borderColor: "var(--line)" }}>A0 (Pre-A1)</th>
                  <th className="p-2 border-r" style=${{ borderColor: "var(--line)" }}>A1</th>
                  <th className="p-2 border-r" style=${{ borderColor: "var(--line)" }}>A2</th>
                  <th className="p-2 border-r" style=${{ borderColor: "var(--line)" }}>B1</th>
                  <th className="p-2 border-r" style=${{ borderColor: "var(--line)" }}>B2</th>
                  <th className="p-2">C1</th>
                </tr>
              </thead>
              <tbody>
                ${chart.map((row) => html`
                  <tr key=${row.stage + row.ageRange} className=${`border-b transition-colors ${row.rowClass}`} style=${{ borderColor: "var(--line)" }}>
                    <td className="p-2.5 font-bold border-r text-left pl-3" style=${{ borderColor: "var(--line)" }}>
                      <span className=${`inline-block px-2 py-0.5 rounded text-[11px] font-bold border ${row.badgeClass}`}>
                        ${row.ageRange}
                      </span>
                    </td>
                    ${row.cells.map((cell) => html`
                      <td key=${cell.cefr} className="p-2 border-r text-[11.5px]" style=${{ borderColor: "var(--line)" }}>
                        ${cell.empty ? html`<span className="text-slate-300">—</span>` : html`
                          <div className="font-semibold text-slate-800">${cell.text}</div>
                        `}
                      </td>
                    `)}
                  </tr>
                `)}
              </tbody>
            </table>
          </div>
        </div>
      `}

      ${subTab === "summer" && html`
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <input className="input w-64" placeholder="Filter levels…" value=${q} onChange=${(e) => setQ(e.target.value)} />
            <span className="muted text-[12px]">Showing ${list.length} levels</span>
          </div>
          <div className="mapping-table-card card overflow-auto scroll-thin">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Winter level</th>
                  <th>Age group</th>
                  <th>Terms to complete</th>
                  <th>Summer equivalent</th>
                  <th>PT</th>
                </tr>
              </thead>
              <tbody>
                ${list.map((l) => html`
                  <tr key=${l.id} style=${current && current.id === l.id ? { background: "var(--bc-blue-50)" } : null}>
                    <td className="font-medium">${l.name}</td>
                    <td className="muted">${l.ageGroupName}</td>
                    <td>${l.termsToComplete}</td>
                    <td>${l.summerMapping ? html`<${Pill} tone="blue">${l.summerMapping}</${Pill}>` : html`<span className="muted">—</span>`}</td>
                    <td>${l.ptRequired ? html`<${Pill} tone="amber">Required</${Pill}>` : html`<${Pill} tone="green">Not needed</${Pill}>`}</td>
                  </tr>
                `)}
              </tbody>
            </table>
          </div>
        </div>
      `}
    </div>`;
  }

  function SettingsModal({ onClose, onSaved }) {
    const [val, setVal] = useState(Svc.getCookie());
    const [testing, setTesting] = useState(false);
    const [testError, setTestError] = useState("");
    const [testStep, setTestStep] = useState("");
    const [testSuccess, setTestSuccess] = useState(false);
    const [simNote, setSimNote] = useState("");
    const [modalTab, setModalTab] = useState("autosync"); // 'autosync' | 'manual'

    const parsed = SAPC.parsePastedAuth(val);
    const hasSessionId = /SAP_SESSIONID/i.test(parsed.cookie);

    async function handleSaveAndTest() {
      setTestError("");
      setSimNote("");
      setTestSuccess(false);

      if (!val.trim()) {
        Svc.setCookie("");
        onSaved(null);
        return;
      }

      setTesting(true);
      try {
        const res = await Svc.testAndSave(val.trim(), setTestStep);
        setTestSuccess(true);
        setTimeout(() => {
          onSaved(res.session);
        }, 800);
      } catch (err) {
        setTestError(err.message || "Failed to connect to SAP.");
      } finally {
        setTesting(false);
        setTestStep("");
      }
    }

    async function handleCheckAutoSync() {
      setTestError("");
      setSimNote("");
      setTestSuccess(false);
      setTesting(true);
      setTestStep("Checking for cookies synced from Extension...");
      try {
        const res = await Svc.fetchServerSyncedCookie();
        if (!res || !res.cookie) {
          throw new Error("No cookies received from the extension yet. Make sure the extension is installed and an SAP page is open in the browser.");
        }
        setTestStep("Testing handshake with SAP...");
        const sess = await Svc.connect(setTestStep);
        setTestSuccess(true);
        setTimeout(() => {
          onSaved(sess);
        }, 800);
      } catch (err) {
        setTestError(err.message || "Failed to connect using synced cookies.");
      } finally {
        setTesting(false);
        setTestStep("");
      }
    }

    function handleSimulateEmptyCookie() {
      setVal("");
      Svc.setCookie("");
      if (Svc.reset) Svc.reset();
      setTestSuccess(false);
      setTestError("Simulated NO_COOKIE state inside sap-hub (localStorage.sap_hub_cookie cleared; browser SAP tab cookies remain untouched).");
      setSimNote("You can now click 'Verify Auto-Sync Connection' to test re-syncing, or close Settings and run a search to inspect how sap-hub handles a missing cookie.");
    }

    return html`<div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm grid place-items-center z-50 p-4" onClick=${onClose}>
      <div className="card w-full max-w-[640px] p-5 shadow-2xl overflow-hidden" onClick=${(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg grid place-items-center" style=${{ background: "var(--bc-blue-50)", color: "var(--bc-blue)" }}>
              <${Icon} name="settings" size=${17} />
            </div>
            <div>
              <div className="font-semibold text-[15px]" style=${{ color: "var(--bc-navy)" }}>SAP Connection & Cookies</div>
              <div className="muted text-[11.5px]">Paste your SAP session cookie or "Copy as fetch"</div>
            </div>
          </div>
          <button className="btn btn-icon" onClick=${onClose}><${Icon} name="x" /></button>
        </div>

        <!-- Mode Switcher -->
        <div className="flex border-b mb-3 text-[12.5px]" style=${{ borderColor: "var(--line)" }}>
          <button
            type="button"
            className=${`tab !mr-4 ${modalTab === "autosync" ? "active" : ""}`}
            onClick=${() => setModalTab("autosync")}
          >
            <${Icon} name="zap" size=${14} /> Auto-Sync ⚡
          </button>
          <button
            type="button"
            className=${`tab !mr-4 ${modalTab === "manual" ? "active" : ""}`}
            onClick=${() => setModalTab("manual")}
          >
            <${Icon} name="copy" size=${14} /> Paste cookies manually
          </button>
        </div>

        ${modalTab === "autosync" ? html`
          <!-- Auto-Sync Extension Guide -->
          <div className="rounded-[10px] p-3.5 text-[12.5px] border space-y-2.5" style=${{ background: "var(--surface)", borderColor: "var(--line)" }}>
            <div className="font-semibold text-slate-800 flex items-center justify-between">
              <span className="flex items-center gap-2 text-blue-700">
                <${Icon} name="zap" size=${16} /> Keep the SAP session synced automatically
              </span>
              <span className="pill pill-green !text-[11px]">One-time setup</span>
            </div>
            <p className="text-slate-600 leading-relaxed text-[12px]">
              A lightweight Edge/Chrome extension pulls the latest cookies from the SAP page automatically every minute and updates the assistant instantly:
            </p>
            <div className="space-y-2 text-slate-700 text-[12px] bg-white p-3 rounded-lg border border-slate-200">
              <div className="flex items-start gap-2">
                <span className="pill pill-blue !text-[11px] !px-1.5 !py-0 shrink-0">1</span>
                <span>Open a new Edge tab and type in the address bar: <code className="bg-slate-100 px-1.5 py-0.5 rounded text-blue-700 font-mono">edge://extensions</code> then press Enter.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="pill pill-blue !text-[11px] !px-1.5 !py-0 shrink-0">2</span>
                <span>Turn on <b>Developer mode</b> from the sidebar or the top of the page.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="pill pill-blue !text-[11px] !px-1.5 !py-0 shrink-0">3</span>
                <span>Click <b>Load unpacked</b> and select this folder:</span>
              </div>
              <div className="mt-1 flex items-center gap-1.5 bg-slate-50 p-2 rounded border border-slate-200 font-mono text-[11px] text-slate-800">
                <span className="truncate flex-1">Select the <b>extension</b> folder from this project in your browser's extension manager.</span>
              </div>
            </div>
            <div className="text-green-700 font-medium text-[11.5px] flex items-center gap-1.5">
              <${Icon} name="check" size=${14} /> Once installed, the extension keeps the local assistant connected in the background.
            </div>
          </div>
        ` : html`
          <!-- Manual Paste -->
          <div className="space-y-2">
            <div className="text-[12px] text-slate-600">
              Copy <code>Copy as fetch</code> from the Network tab on the SAP page and paste it here:
            </div>
            <textarea
              className="input !h-28 py-2 font-mono text-[11px] leading-relaxed resize-none"
              value=${val}
              onChange=${(e) => { setVal(e.target.value); setTestError(""); }}
              placeholder=${'fetch("https://prd-sap.sms.britishcouncil.org/sap/bc/webdynpro/sap/z_her_wa_student?...", { "headers": { "cookie": "SAP_SESSIONID_S4P_100=...; sap-usercontext=..." } })'}
            ></textarea>
          </div>
        `}

        <!-- Status & Validation Info -->
        <div className="mt-2.5 flex items-center justify-between text-[12px]">
          <div>
            ${!val.trim()
        ? html`<span className="muted">Empty — connect SAP to search live records</span>`
        : hasSessionId
          ? html`<${Pill} tone="green" icon="check">SAP_SESSIONID found</${Pill}>`
          : html`<${Pill} tone="amber" icon="alert">Warning: No SAP_SESSIONID detected in input</${Pill}>`}
          </div>
          ${testing && html`<span className="muted flex items-center gap-1.5 text-[11.5px]">
            <${Icon} name="refresh" size=${13} className="animate-spin text-blue-600" />
            ${testStep || "Testing connection with SAP…"}
          </span>`}
          ${testSuccess && html`<span className="text-green-700 font-semibold flex items-center gap-1">
            <${Icon} name="check" size=${14} /> Connected successfully!
          </span>`}
        </div>

        ${testError && html`<div className="mt-2.5 rounded-[8px] p-2.5 text-[12px] flex items-start gap-2" style=${{ background: "var(--red-50)", color: "var(--red)" }}>
          <${Icon} name="alert" size=${16} className="shrink-0 mt-0.5" />
          <div className="flex-1">
            <b>Connection Failed: </b>${testError}
            <div className="mt-1 opacity-90 text-[11px]">${simNote || "If you see 403 Forbidden, the cookies have expired — refresh the SAP page and copy a new fetch request."}</div>
          </div>
        </div>`}

        <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t flex-wrap" style=${{ borderColor: "var(--line)" }}>
          <div className="flex items-center gap-2">
            <button className="btn" type="button" onClick=${() => { setVal(""); Svc.setCookie(""); onSaved(null); }} disabled=${testing}>
              Clear Saved Cookie
            </button>
            <button
              className="btn !border-amber-300 !text-amber-800 hover:!bg-amber-50"
              type="button"
              onClick=${handleSimulateEmptyCookie}
              disabled=${testing}
              title="Clears only sap_hub_cookie in localStorage so you can safely test disconnected/NO_COOKIE behavior without touching SAP tab cookies"
            >
              Test Empty Cookie
            </button>
          </div>
          <div className="flex gap-2">
            <button className="btn" type="button" onClick=${onClose} disabled=${testing}>Cancel</button>
            ${modalTab === "autosync" ? html`
              <button
                className="btn btn-primary"
                type="button"
                onClick=${handleCheckAutoSync}
                disabled=${testing}
              >
                <${Icon} name=${testing ? "refresh" : "zap"} size=${14} className=${testing ? "animate-spin" : ""} />
                ${testing ? "Checking..." : "Verify Auto-Sync Connection"}
              </button>
            ` : html`
              <button
                className="btn btn-primary"
                type="button"
                onClick=${handleSaveAndTest}
                disabled=${testing}
              >
                <${Icon} name=${testing ? "refresh" : "zap"} size=${14} className=${testing ? "animate-spin" : ""} />
                ${testing ? "Testing..." : "Save & Connect"}
              </button>
            `}
          </div>
        </div>
      </div>
    </div>`;
  }

  // ==========================================================================
  // Registration Details Modal (SAP ZHER_WA_REGISTRATION read-only view)
  // ==========================================================================
  function RegistrationDetailsModal({
    booking,
    studentId,
    studentName,
    accountBalance = null,
    allBookings = [],
    cachedResult,
    seatCheckInfo = null,
    onCheckSeats = null,
    onBookAvailableSeat = null,
    onDetailsLoaded,
    onSelectRow,
    onRebook,
    canRebook = false,
    onClose,
  }) {
    const [loading, setLoading] = useState(!cachedResult);
    const [step, setStep] = useState("");
    const [error, setError] = useState("");
    const [liveData, setLiveData] = useState(cachedResult || null);
    const [use12Hour, setUse12Hour] = useState(() => {
      try {
        return localStorage.getItem("sap_hub_time_format") !== "24h";
      } catch (_) {
        return true;
      }
    });

    const toggleTimeFormat = (to12h) => {
      const next = typeof to12h === "boolean" ? to12h : !use12Hour;
      setUse12Hour(next);
      try {
        localStorage.setItem("sap_hub_time_format", next ? "12h" : "24h");
      } catch (_) { }
    };

    useEffect(() => {
      setLiveData(cachedResult || null);
      setError("");
      setLoading(!cachedResult);
    }, [studentId, booking && booking.className, booking && booking.session, booking && booking.status, cachedResult]);

    async function loadFromSap() {
      if (!studentId || !booking || !Svc.fetchRegistrationRowDetails) return;
      setLoading(true);
      setError("");
      setStep("Reading registration details from SAP…");
      try {
        const res = await Svc.fetchRegistrationRowDetails({
          studentId,
          booking,
          onStep: setStep,
        });
        setLiveData(res);
        if (onDetailsLoaded) onDetailsLoaded(res);
      } catch (err) {
        setError(err.message || "Could not load SAP Registration details.");
      } finally {
        setLoading(false);
        setStep("");
      }
    }

    useEffect(() => {
      if (!cachedResult) {
        loadFromSap();
      }
    }, [studentId, booking && booking.className, booking && booking.session, booking && booking.status]);

    if (!booking) return null;

    const fmt12 = (SAPC && SAPC.formatClassTime12h) || ((x) => x);
    const fmt24 = (SAPC && SAPC.formatClassTime24h) || ((x) => x);
    const fmtClsTime = (str) => (use12Hour ? fmt12(str) : fmt24(str));
    const fmtAmt = (val, cur = "") => {
      if (val === undefined || val === null || val === "") return "—";
      return SAPC && SAPC.formatSapAmount ? SAPC.formatSapAmount(val, cur) : (cur ? `${val} ${cur}` : val);
    };
    const isNegAmt = (val) => String(val || "").trim().endsWith("-") || String(val || "").trim().startsWith("-");
    const cleanVal = (v) => {
      let s = String(v || "").trim().replace(/\s*\bEmpty$/i, "").trim();
      s = s
        .replace(
          /\s*(?:Object abbr\.|Academic Session \(Desc\.\)|Academic Year|Start Date|End Date|CancDate|Date in Format YYYYMMDD|User Name|Amount|Crcy|Canc\.\s*Reason \(Desc\.\)|Attended Status|Origin module booking|Booking Status|Installment plan type ID)\s*$/i,
          ""
        )
        .trim();
      if (!s || /^0000$/i.test(s) || /^00:00:00$/i.test(s) || /^empty$/i.test(s)) {
        return "";
      }
      return s;
    };

    const dates = bookingDates(booking);
    const hasLiveMatch = Boolean(liveData && liveData.foundInRegistrations);
    // Keep extracted details even if row wasn't highlighted in active LIST_VIEW
    const det = (liveData && liveData.details) || {};
    const matched = (hasLiveMatch && liveData && liveData.matchedRow) || {};
    const cd = det.courseDetails || {};
    const ch = det.changeData || {};
    const it = det.itemTotal || {};
    const po = det.paymentOptions || {};
    const pt = det.placementTest || {};
    const services = det.services || [];
    const regs = (liveData && liveData.registrations) || [];
    const totalCurrency = cleanVal(it.currency) || (services[0] && cleanVal(services[0].currency)) || (accountBalance && accountBalance.currency) || "EGP";

    const pickUntruncatedClass = (...cands) => {
      const valid = cands.map(cleanVal).filter(Boolean);
      const full = valid.find((c) => !/\.{2,}$|…$/.test(c));
      return full || valid[0] || "—";
    };

    const displayCourse = cleanVal(cd.course) || cleanVal(matched.course) || cleanVal(booking.courseCode) || "—";
    const displayYear = cleanVal(cd.year) || cleanVal(matched.year) || (String(booking.session || "").match(/\b(20\d{2})\b/)?.[1]) || "—";
    const displayPeriod = cleanVal(cd.period) || cleanVal(matched.period) || dates.sessionName || "—";
    const displayOrigin = cleanVal(cd.origin) || cleanVal(matched.bookingSource) || cleanVal(booking.bookingSource) || "—";
    const displayStatus = cleanVal(cd.status) || cleanVal(matched.status) || cleanVal(booking.status) || "—";
    const rawClass = pickUntruncatedClass(booking.className, cd.className, matched.className, booking.courseDescription);
    const displayClass = fmtClsTime(rawClass);
    const displayCourseTitle = fmtClsTime(cleanVal(booking.courseDescription) || displayClass || displayCourse);
    const displayCentre = cleanVal(booking.teachingCentre) || "—";
    const schedInfo = (SAPC && SAPC.parseClassScheduleInfo) ? SAPC.parseClassScheduleInfo(rawClass, booking.session || "") : {};
    const isConsultType = Boolean(isConsultation(booking) || /consult|placement|adcon|ylcon|\bpt\b/i.test(`${displayCourse} ${rawClass} ${displayCourseTitle}`));

    const ptDate = cleanVal(pt.date) || "";
    const ptTimeSlotRaw = cleanVal(pt.timeSlot) || cleanVal(booking.appointmentTimeSlot) || "";
    const ptTimeSlotFormatted = ptTimeSlotRaw ? fmtClsTime(ptTimeSlotRaw.replace(/\s+/g, " ").trim()) : "";
    const ptAttendanceStatus = cleanVal(pt.attendanceStatus) || cleanVal(booking.attendanceStatus) || "";
    const headerLevel = cleanVal(det.headerLevel) || "";
    const exactTimeRange = (use12Hour ? schedInfo.timeRange12h : schedInfo.timeRange24h) || ptTimeSlotFormatted;
    const exactDays = schedInfo.daysText || "";
    const exactScheduleSummary = [exactDays, exactTimeRange].filter(Boolean).join(" · ");

    const liveBegin = ptDate || cleanVal(cd.begin) || cleanVal(matched.startDate) || "";
    const liveEnd = ptDate || cleanVal(cd.end) || cleanVal(matched.endDate) || "";
    const isCatalogPeriod = Boolean(dates.isAnnualPeriod || /permanent\s*offer/i.test(`${dates.sessionName || ""} ${displayPeriod || ""} ${booking.session || ""}`));
    const hasExactDates = Boolean(ptDate || cleanVal(booking.actualStartDate) || cleanVal(matched.startDate) || (!isCatalogPeriod && (liveBegin || dates.start)));
    const displayBegin = liveBegin || cleanVal(booking.actualStartDate) || (hasExactDates ? dates.start : "") || "";
    const displayEnd = liveEnd || cleanVal(booking.actualEndDate) || (hasExactDates ? dates.end : "") || "";
    const isSameDayAppointment = Boolean(isConsultType || (displayBegin && (!displayEnd || displayBegin === displayEnd) && (ptDate || ptTimeSlotFormatted)));
    const displayCancDate = cleanVal(cd.cancDate) || "";
    const displayReason = cleanVal(cd.reason) || "";
    const isCancelledBooking = /cancel/i.test(displayStatus);
    const isWaitlistRow = Boolean(isWaitlistBooking && isWaitlistBooking(booking) && !isCancelledBooking);
    const bookingTypeVal = cleanVal(booking.bookingType) || (isWaitlistRow ? "Waiting list registration" : "");
    const isPrebookedBooking = !isCancelledBooking && !isWaitlistRow && /prebook|reserv/i.test(displayStatus);
    const seatRes = seatCheckInfo && seatCheckInfo.result;
    const seatLoading = Boolean(seatCheckInfo && seatCheckInfo.loading);

    const changedUser = cleanVal(ch.changed && ch.changed.user);
    const changedDate = cleanVal(ch.changed && ch.changed.date);
    const changedTimeRaw = cleanVal(ch.changed && ch.changed.time);
    const changedTime = changedTimeRaw ? fmtClsTime(changedTimeRaw) : "";
    const createdUser = cleanVal(ch.created && ch.created.user);
    const createdDate = cleanVal(ch.created && ch.created.date) || cleanVal(booking.bookingDate) || "";
    const createdTimeRaw = cleanVal(ch.created && ch.created.time) || cleanVal(booking.bookingTime);
    const createdTime = createdTimeRaw ? fmtClsTime(createdTimeRaw) : "";

    const describeActor = (user, originHint) => {
      const u = cleanVal(user);
      const o = cleanVal(originHint);
      const isWebshopUser = /^T_SRT_CO$/i.test(u) || /^WEBSHOP$/i.test(u) || /^SAP_WFRT$/i.test(u);
      const isWebshopOrigin = /webshop|online|portal/i.test(o);
      if (isWebshopUser || (!u && isWebshopOrigin)) {
        return {
          title: "Online Self-Booking (Webshop)",
          arSub: "Student booked online via Webshop",
          sysTag: u ? `SAP System: ${u}` : "",
          tone: "blue",
        };
      }
      if (u) {
        return {
          title: `Advisor: ${u}`,
          arSub: isWebshopOrigin ? "Updated by Customer Service / Advisor" : (o && o !== "—" ? `${o} · Customer Service Advisor` : "Booked by Advisor"),
          sysTag: o && o !== "—" ? o : "",
          tone: "slate",
        };
      }
      if (o && o !== "—") {
        return {
          title: o,
          arSub: "Booking origin recorded in SAP",
          sysTag: "",
          tone: "slate",
        };
      }
      return {
        title: "Not recorded in History table",
        arSub: "Click Refresh SAP to read advisor name from record",
        sysTag: "",
        tone: "muted",
      };
    };

    const createdActor = describeActor(createdUser, displayOrigin);
    const changedActor = changedUser ? describeActor(changedUser, "") : null;
    const hasMeaningfulChange = Boolean(
      changedUser &&
      (changedUser !== createdUser ||
        (changedDate && changedDate !== createdDate) ||
        (changedTimeRaw && changedTimeRaw !== createdTimeRaw))
    );

    // Cross-reference SAP FPL9 Account Balance (already loaded on profile) by Class/Course name
    const fpl9Match = (() => {
      if (!accountBalance || (!Array.isArray(accountBalance.lineItems) && !Array.isArray(accountBalance.payments))) {
        return null;
      }
      const normMatch = (s) =>
        String(s || "")
          .replace(/\.{2,}$|…$/, "")
          .replace(/(\d{1,2}):(\d{2})\s*(am|pm)/gi, "")
          .replace(/[\s\-_/–—\(\):]+/g, "")
          .toLowerCase();
      const targetKeys = [rawClass, booking.className, booking.courseDescription, matched.className]
        .map(normMatch)
        .filter((x) => x.length >= 6);
      const targetBeg = String(rawClass || booking.className || "").match(/\bbeg\s*([a-e])\b/i)?.[1]?.toLowerCase() || "";
      const items = (accountBalance.lineItems || []).filter((li) => {
        const liNorm = normMatch(li.classCourse || "");
        if (!liNorm) return false;
        const liBeg = String(li.classCourse || "").match(/\bbeg\s*([a-e])\b/i)?.[1]?.toLowerCase() || "";
        if (targetBeg && liBeg && targetBeg !== liBeg) return false;
        return targetKeys.some((k) => liNorm === k || liNorm.includes(k) || k.includes(liNorm));
      });
      if (items.length === 0) return null;

      const regNo = (items.find((i) => i.regNo) || {}).regNo || "";
      const feeLines = items.filter((i) => !i.isPaymentLine && i.debitVal > 0);
      const payLines = items.filter((i) => i.isPaymentLine);
      const openItem = items.find((i) => i.openVal > 0.01);
      const clearingDocs = new Set(items.map((i) => i.clearingDoc || i.docNo).filter(Boolean));
      const matchingReceipt = (accountBalance.payments || []).find(
        (p) => clearingDocs.has(p.docNo) || (regNo && Array.isArray(p.regNos) && p.regNos.includes(regNo))
      );

      const feeVal = feeLines.reduce((sum, i) => sum + (i.debitVal || 0), 0);
      const paidVal = matchingReceipt
        ? matchingReceipt.netAmount
        : payLines.reduce((sum, i) => sum + Math.max(0, (i.creditVal || 0) - (i.debitVal || 0)), 0);
      const openVal = items.reduce((sum, i) => sum + Math.max(0, i.openVal || 0), 0);
      const isPaid = !isCancelledBooking && !openItem && (paidVal > 0 || (feeLines.length > 0 && openVal <= 0.01));
      return {
        regNo,
        feeVal,
        paidVal,
        openVal,
        isPaid,
        hasOpenDue: Boolean(openItem || openVal > 0.01),
        dueDate: (openItem && openItem.dueDate) || "",
        receiptNo: (matchingReceipt && matchingReceipt.docNo) || (payLines[0] && payLines[0].docNo) || "",
        payDate: (matchingReceipt && matchingReceipt.postedDate) || (payLines[0] && payLines[0].postedDate) || "",
        methodLabel:
          (matchingReceipt && matchingReceipt.methodLabel) ||
          (payLines[0] && payLines[0].docType ? (SAPC && SAPC.mapPaymentDocType ? SAPC.mapPaymentDocType(payLines[0].docType) : payLines[0].docType) : ""),
        currency: (items[0] && items[0].currency) || totalCurrency,
      };
    })();

    // Sibling bookings booked at the same moment (fallback when SAP MODREGID shows single or archived table)
    const siblingBookings = (() => {
      if (regs.length > 1 || !Array.isArray(allBookings) || allBookings.length <= 1) return [];
      const bDate = cleanVal(booking.bookingDate);
      const bTime = cleanVal(booking.bookingTime);
      if (!bDate) return [];
      return allBookings.filter((ob) => {
        if (!ob || ob === booking) return false;
        if (cleanVal(ob.bookingDate) !== bDate) return false;
        if (bTime && cleanVal(ob.bookingTime) && Math.abs(
          (parseInt(bTime.slice(0, 2), 10) * 60 + parseInt(bTime.slice(3, 5), 10)) -
          (parseInt(cleanVal(ob.bookingTime).slice(0, 2), 10) * 60 + parseInt(cleanVal(ob.bookingTime).slice(3, 5), 10))
        ) > 5) return false;
        return (ob.className !== booking.className || ob.status !== booking.status);
      });
    })();

    const fieldRow = (lbl, val, mono = false, valueCls = "text-slate-900") => html`
      <div className="flex flex-col gap-0.5 bg-slate-50/80 border border-slate-200/80 rounded-[8px] px-2.5 py-1.5">
        <span className="text-[10.5px] font-semibold text-slate-500 uppercase tracking-wide">${lbl}</span>
        <span className=${`text-[12.5px] font-semibold ${valueCls} ${mono ? "num font-mono" : ""}`}>${val || "—"}</span>
      </div>`;

    const displayPayableLabel = it.payableAmount
      ? fmtAmt(it.payableAmount, totalCurrency)
      : fpl9Match && fpl9Match.feeVal > 0
      ? fmtAmt(fpl9Match.feeVal, fpl9Match.currency)
      : "—";

    return html`<div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs grid place-items-center z-[75] p-4" onClick=${onClose}>
      <div className="card modal-pop w-full max-w-[880px] max-h-[90vh] flex flex-col shadow-2xl overflow-hidden bg-white" onClick=${(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b flex items-center justify-between gap-3 bg-gradient-to-r from-slate-50 to-blue-50/40" style=${{ borderColor: "var(--line)" }}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg grid place-items-center shrink-0 shadow-xs" style=${{ background: "var(--bc-blue)", color: "#fff" }}>
              <${Icon} name="calendar" size=${18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-[15px] truncate" style=${{ color: "var(--bc-navy)" }}>
                  ${displayCourseTitle}
                </span>
                ${isWaitlistRow
                  ? html`<span className="pill pill-purple inline-flex items-center gap-1 !text-[10.5px] font-bold">
                      <${Icon} name="clock" size=${11} />
                      <span>Waitlist</span>
                    </span>`
                  : html`<${Pill} tone=${bookingStatusTone(displayStatus, bookingTypeVal)}>${displayStatus}</${Pill}>`}
                ${bookingTypeVal && html`
                  <span className="pill pill-gray !text-[10px] font-medium" title="SAP Booking Type">
                    ${bookingTypeVal}
                  </span>
                `}
                ${hasLiveMatch && html`<span className="pill pill-green !text-[10px] font-semibold">Live SAP Verified</span>`}
                ${fpl9Match && fpl9Match.isPaid && html`<span className="pill pill-green !text-[10px] font-bold">Paid · ${fmtAmt(fpl9Match.paidVal || fpl9Match.feeVal, fpl9Match.currency)}</span>`}
                ${fpl9Match && fpl9Match.hasOpenDue && !isCancelledBooking && html`<span className="pill pill-amber !text-[10px] font-bold">Unpaid · ${fmtAmt(fpl9Match.openVal, fpl9Match.currency)} Due</span>`}
              </div>
              <div className="text-[11.5px] muted truncate">
                ${studentName ? `${studentName} · ` : ""}ID ${studentId}${displayCentre !== "—" ? ` · ${displayCentre}` : ""}${fpl9Match && fpl9Match.regNo ? ` · Reg #${fpl9Match.regNo}` : ""}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex rounded-[6px] border bg-slate-100 p-0.5 shrink-0" style=${{ borderColor: "var(--line)" }} title="Switch between 12-hour (AM/PM) and 24-hour time format">
              <button
                type="button"
                onClick=${() => toggleTimeFormat(true)}
                className=${`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold transition-all ${use12Hour ? "bg-blue-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
              >
                12h
              </button>
              <button
                type="button"
                onClick=${() => toggleTimeFormat(false)}
                className=${`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold transition-all ${!use12Hour ? "bg-blue-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
              >
                24h
              </button>
            </div>
            ${!isConsultType && isWaitlistRow && onCheckSeats && html`
              <button
                type="button"
                className="btn !h-7 !px-2.5 text-[11.5px]"
                style=${{ background: "#f3e8ff", color: "#6b21a8", borderColor: "#d8b4fe" }}
                onClick=${onCheckSeats}
                disabled=${seatLoading}
                title="Check live seat availability in SAP for this class"
              >
                <${Icon} name=${seatLoading ? "refresh" : "users"} size=${13} className=${seatLoading ? "animate-spin" : ""} />
                <span>${seatLoading ? "Checking…" : "Check Seats"}</span>
              </button>
            `}
            <button type="button" className="btn !h-7 !px-2.5 text-[11.5px]" onClick=${loadFromSap} disabled=${loading} title="Refresh from SAP Registration">
              <${Icon} name="refresh" size=${13} className=${loading ? "animate-spin" : ""} />
              <span>${loading ? "Loading…" : "Refresh SAP"}</span>
            </button>
            <button type="button" className="btn btn-icon !h-7 !w-7" onClick=${onClose} title="Close">
              <${Icon} name="x" size=${15} />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto scroll-thin space-y-3.5 text-[12px]">
          ${loading && html`
            <div className="rounded-[9px] px-3 py-2 bg-blue-50 border border-blue-200 text-blue-900 flex items-center gap-2">
              <${Icon} name="refresh" size=${14} className="animate-spin shrink-0 text-blue-600" />
              <span className="font-medium">${step || "Reading live registration details from SAP (read-only)…"}</span>
            </div>
          `}

          ${error && html`
            <div className="rounded-[8px] px-3 py-2 bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
              <${Icon} name="alert" size=${15} className="shrink-0 mt-0.5 text-amber-600" />
              <div>
                <b>Live SAP lookup note: </b>${error}
                <div className="text-[11px] opacity-80 mt-0.5">Showing booking info already loaded from SAP Booking History & Account Balance below.</div>
              </div>
            </div>
          `}

          ${seatCheckInfo && html`
            <div className=${`rounded-[10px] px-3.5 py-2.5 border flex flex-col gap-2 ${
              seatCheckInfo.loading
                ? "bg-purple-50/70 border-purple-200 text-purple-900"
                : seatCheckInfo.error
                  ? "bg-amber-50 border-amber-200 text-amber-900"
                  : seatRes && seatRes.available
                    ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                    : "bg-slate-50 border-slate-200 text-slate-800"
            }`}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <${Icon}
                    name=${seatCheckInfo.loading ? "refresh" : seatCheckInfo.error ? "alert" : seatRes && seatRes.available ? "check" : "info"}
                    size=${15}
                    className=${seatCheckInfo.loading ? "animate-spin text-purple-600" : seatRes && seatRes.available ? "text-emerald-600" : "text-slate-600"}
                  />
                  ${seatCheckInfo.loading && html`<span className="font-semibold">Checking live seat availability in SAP…</span>`}
                  ${!seatCheckInfo.loading && seatCheckInfo.error && html`<span><b>Seat check failed: </b>${seatCheckInfo.error}</span>`}
                  ${!seatCheckInfo.loading && !seatCheckInfo.error && seatRes && seatRes.available && html`
                    <span className="font-bold text-emerald-800">
                      ✓ ${seatRes.remainingSeats} seat${seatRes.remainingSeats === 1 ? "" : "s"} currently available in this class
                      ${seatRes.maxCapacity ? html`<span className="font-normal text-[11px] opacity-80"> (of ${seatRes.maxCapacity})</span>` : null}
                    </span>
                  `}
                  ${!seatCheckInfo.loading && !seatCheckInfo.error && seatRes && !seatRes.available && html`
                    <span className="font-semibold">
                      ${seatRes.status === "ended"
                        ? "Class has already ended in SAP"
                        : seatRes.status === "not_found"
                          ? "Class is not currently open for booking in SAP"
                          : "Currently full (0 seats available)"}
                    </span>
                  `}
                </div>
                ${!seatCheckInfo.loading && seatRes && seatRes.available && seatRes.matchedClass && onBookAvailableSeat && html`
                  <button
                    type="button"
                    className="btn !h-7 !px-3 text-[11.5px] font-bold"
                    style=${{ background: "#059669", color: "#fff", borderColor: "#047857" }}
                    onClick=${() => onBookAvailableSeat(seatRes.matchedClass)}
                  >
                    <${Icon} name="plus" size=${13} />
                    <span>Book Slot</span>
                  </button>
                `}
              </div>
              ${!seatCheckInfo.loading && seatRes && !seatRes.available && Array.isArray(seatRes.alternatives) && seatRes.alternatives.length > 0 && html`
                <div className="pt-1 border-t border-slate-200/80 flex flex-col gap-1.5">
                  <div className="text-[11px] font-semibold text-slate-700">Available alternative slots for this course (${seatRes.alternatives.length}):</div>
                  <div className="flex flex-wrap gap-1.5">
                    ${seatRes.alternatives.map((alt, idx) => html`
                      <button
                        key=${alt.rowIndex != null ? `alt-${alt.rowIndex}` : `alt-${idx}`}
                        type="button"
                        className="btn !h-auto !py-1 !px-2 text-[11px] text-left bg-white hover:bg-emerald-50 border-slate-200 hover:border-emerald-300"
                        onClick=${() => onBookAvailableSeat && onBookAvailableSeat(alt)}
                        title="Click to open booking with this alternative class"
                      >
                        <span className="font-semibold text-slate-800">${alt.classDesc || alt.classShort || "Class"}</span>
                        <span className="pill pill-green !text-[10px] font-bold ml-1">${alt.remainCapacity} left</span>
                      </button>
                    `)}
                  </div>
                </div>
              `}
            </div>
          `}

          <!-- 4 Clear Summary Cards (What, When, Who & When Booked, Fees & Payment) -->
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <!-- Card 1: What was booked -->
            <div className="rounded-[10px] border border-blue-200/80 bg-gradient-to-br from-blue-50/75 to-white p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-blue-900 flex items-center gap-1.5">
                  <${Icon} name="cap" size=${14} className="text-blue-700" />
                  <span>What Was Booked</span>
                </span>
                <span className="pill pill-blue !text-[10px] font-bold">
                  ${isConsultType ? "Placement / Consultation" : "Course Booking"}
                </span>
              </div>
              <div className="text-[13.5px] font-bold text-slate-900 leading-snug select-text">${displayClass}</div>
              <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                <span className="pill pill-gray !text-[10.5px] font-mono font-semibold">${displayCourse}</span>
                ${schedInfo.termText && html`<span className="pill pill-amber !text-[10.5px] font-bold font-mono">${schedInfo.termText}</span>`}
                ${displayCentre !== "—" && html`<span className="pill pill-slate !text-[10.5px]">${displayCentre}</span>`}
                ${headerLevel && html`<span className="pill pill-green !text-[10.5px] font-bold">Level: ${headerLevel}</span>`}
                ${bookingTypeVal && html`<span className=${`pill ${isWaitlistRow ? "pill-purple" : "pill-gray"} !text-[10.5px] font-semibold`}>Type: ${bookingTypeVal}</span>`}
              </div>
              ${booking.teacherName && html`
                <div className="text-[11.5px] text-slate-700"><b>Teacher:</b> ${booking.teacherName}</div>
              `}
            </div>

            <!-- Card 2: Exact Appointment / Class Dates & Schedule -->
            <div className="rounded-[10px] border border-emerald-200/80 bg-gradient-to-br from-emerald-50/65 to-white p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-emerald-950 flex items-center gap-1.5">
                  <${Icon} name="clock" size=${14} className="text-emerald-700" />
                  <span>${isSameDayAppointment ? "Appointment Schedule" : "Class Schedule"}</span>
                </span>
                ${ptAttendanceStatus && html`
                  <span className=${`pill ${/attend/i.test(ptAttendanceStatus) ? "pill-green" : /no\s*show|absen|cancel/i.test(ptAttendanceStatus) ? "pill-red" : "pill-amber"} !text-[10px] font-bold`}>
                    ${ptAttendanceStatus}
                  </span>
                `}
              </div>
              <div className="text-[14px] font-bold text-slate-900 num">
                ${isSameDayAppointment
                  ? (displayBegin
                      ? `${fmtDate(displayBegin)}${ptTimeSlotFormatted ? ` · ${ptTimeSlotFormatted}` : ""}`
                      : (loading ? "Loading appointment from SAP…" : "Appointment not recorded in this entry"))
                  : (displayBegin || displayEnd
                      ? `${displayBegin ? fmtDate(displayBegin) : "—"} → ${displayEnd ? fmtDate(displayEnd) : "—"}`
                      : (loading ? "Loading dates…" : "Dates unavailable"))}
              </div>
              <div className="text-[11.5px] text-slate-700 flex items-center gap-2 flex-wrap">
                ${exactScheduleSummary && !isSameDayAppointment && html`
                  <span className="font-semibold text-blue-900">${exactScheduleSummary}</span>
                `}
                ${isConsultType && displayPeriod !== "—" && html`
                  <span className="muted">Offer: ${displayYear !== "—" ? `${displayYear} ` : ""}${displayPeriod}</span>
                `}
                ${!isConsultType && dates.periodStart && displayBegin && dates.periodStart !== displayBegin && html`
                  <span className="muted">Session Period: ${fmtDate(dates.periodStart)} → ${fmtDate(dates.periodEnd)}</span>
                `}
              </div>
            </div>

            <!-- Card 3: Who booked / modified & exact timestamps -->
            <div className="rounded-[10px] border border-slate-200 bg-gradient-to-br from-slate-50/90 to-white p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                  <${Icon} name="user" size=${14} className="text-slate-600" />
                  <span>Booked By & When</span>
                </span>
                ${displayOrigin !== "—" && html`<span className="pill pill-slate !text-[10px] font-semibold">${displayOrigin}</span>`}
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-[13px] font-bold text-slate-900">${createdActor.title}</div>
                  <div className="text-[11px] text-slate-500">${createdActor.arSub}</div>
                </div>
                <div className="text-right">
                  <div className="text-[12.5px] font-mono font-bold text-[#092b57] num">
                    ${createdDate ? fmtDate(createdDate) : (loading ? "…" : "—")}${createdTime ? ` · ${createdTime}` : ""}
                  </div>
                  ${createdActor.sysTag && html`<div className="text-[10px] font-mono muted">${createdActor.sysTag}</div>`}
                </div>
              </div>
              ${hasMeaningfulChange && changedActor && html`
                <div className="pt-1.5 border-t border-slate-200/70 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-600">
                    <b>Last Changed:</b> ${changedActor.title}
                  </span>
                  <span className="font-mono font-semibold text-slate-800 num">
                    ${changedDate ? fmtDate(changedDate) : ""}${changedTime ? ` · ${changedTime}` : ""}
                  </span>
                </div>
              `}
              ${displayCancDate && html`
                <div className="pt-1.5 border-t border-red-200/70 flex items-center justify-between gap-2 text-[11px] text-red-700 font-semibold">
                  <span>Cancelled on: ${fmtDate(displayCancDate)}</span>
                  ${displayReason && html`<span>Reason: ${displayReason}</span>`}
                </div>
              `}
            </div>

            <!-- Card 4: Fees & Payment Status (Live SAP + FPL9 cross-check) -->
            <div className="rounded-[10px] border border-amber-200/80 bg-gradient-to-br from-amber-50/45 to-white p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                  <${Icon} name="coins" size=${14} className="text-amber-700" />
                  <span>Fees & Payment</span>
                </span>
                ${fpl9Match
                  ? (fpl9Match.isPaid
                      ? html`<span className="pill pill-green !text-[10px] font-bold">Paid ✓</span>`
                      : fpl9Match.hasOpenDue
                      ? html`<span className="pill pill-amber !text-[10px] font-bold">Awaiting Payment</span>`
                      : null)
                  : isPrebookedBooking
                  ? html`<span className="pill pill-amber !text-[10px] font-bold">Prebooked · Awaiting Payment</span>`
                  : (isCancelledBooking ? html`<span className="pill pill-red !text-[10px]">Cancelled</span>` : null)}
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-[15px] font-bold text-[#092b57] num">${displayPayableLabel}</div>
                ${it.discountAmount && !/^0(?:[.,]0+)?$/.test(cleanVal(it.discountAmount)) && html`
                  <span className="text-[11px] font-semibold text-emerald-700 num">
                    Discount: ${fmtAmt(it.discountAmount, totalCurrency)}
                  </span>
                `}
              </div>
              ${fpl9Match ? html`
                <div className="text-[11px] text-slate-700 space-y-0.5 pt-1 border-t border-amber-200/60">
                  ${fpl9Match.receiptNo && html`
                    <div className="flex items-center justify-between gap-2">
                      <span><b>Receipt / Doc #:</b> <span className="font-mono">${fpl9Match.receiptNo}</span></span>
                      <span className="font-semibold">${fpl9Match.methodLabel || ""}${fpl9Match.payDate ? ` · ${fmtDate(fpl9Match.payDate)}` : ""}</span>
                    </div>
                  `}
                  ${fpl9Match.regNo && html`
                    <div className="flex items-center justify-between gap-2 text-[10.5px] muted">
                      <span>SAP Reg. No.: <span className="font-mono font-semibold text-slate-700">${fpl9Match.regNo}</span></span>
                      ${fpl9Match.hasOpenDue && fpl9Match.dueDate && html`<span className="text-amber-800 font-semibold">Due: ${fmtDate(fpl9Match.dueDate)}</span>`}
                    </div>
                  `}
                </div>
              ` : html`
                <div className="text-[11px] muted">
                  ${po.instalmentType
                    ? `Instalment: ${po.instalmentType}`
                    : isPrebookedBooking
                    ? "Prebooked (24-hour hold) — no payment receipt recorded in account yet"
                    : "No separate payment receipt linked in FPL9 for this booking."}
                </div>
              `}
            </div>
          </div>

          <!-- SAP Technical Course & Change Details (compact collapsible-feel card) -->
          <div className="rounded-[10px] border p-3 space-y-2.5" style=${{ borderColor: "var(--line)" }}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="font-bold text-[12.5px] flex items-center gap-1.5" style=${{ color: "var(--bc-navy)" }}>
                <${Icon} name="info" size=${14} className="muted" />
                <span>SAP Record Fields</span>
              </div>
              <span className="text-[10.5px] muted">
                ${hasLiveMatch ? "Synced live from SAP ZHER_WA_REGISTRATION" : "From SAP Booking History"}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              ${fieldRow("Course", displayCourse, true)}
              ${fieldRow("Year", displayYear, true)}
              ${fieldRow("Period", displayPeriod)}
              ${fieldRow("Origin", displayOrigin)}
              ${fieldRow("Booking Type", bookingTypeVal || "—")}
              ${fieldRow("Status", isWaitlistRow ? `${displayStatus} (Waitlist)` : displayStatus)}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <div className="sm:col-span-2">${fieldRow("Class", displayClass)}</div>
              ${fieldRow(isSameDayAppointment ? "Appointment Date" : "Start Date", displayBegin ? fmtDate(displayBegin) : "—", true)}
              ${fieldRow(isSameDayAppointment ? "Time Slot" : "End Date", isSameDayAppointment ? (ptTimeSlotFormatted || "—") : (displayEnd ? fmtDate(displayEnd) : "—"), true)}
              ${fieldRow(displayCancDate ? "Canc. Date" : (ptAttendanceStatus ? "Attendance" : "Canc. Date"), displayCancDate ? fmtDate(displayCancDate) : (ptAttendanceStatus || "—"), Boolean(displayCancDate))}
            </div>
          </div>

          <!-- Course fee and Services + Item total -->
          ${(services.length > 0 || it.payableAmount || it.totalAmount || po.instalmentType) && html`
            <div className="rounded-[10px] border p-3 space-y-2.5" style=${{ borderColor: "var(--line)" }}>
              <div className="font-bold text-[12.5px] flex items-center justify-between" style=${{ color: "var(--bc-navy)" }}>
                <span className="flex items-center gap-1.5"><${Icon} name="coins" size=${14} className="muted" />Course fee and Services</span>
                ${po.instalmentType && html`<span className="pill pill-blue !text-[10.5px]">Instalment: ${po.instalmentType}</span>`}
              </div>
              ${services.length > 0 && html`
                <div className="overflow-x-auto border rounded-[8px]" style=${{ borderColor: "var(--line)" }}>
                  <table className="tbl tbl-compact">
                    <thead>
                      <tr>
                        <th>Service description</th>
                        <th>Fee</th>
                        <th>Discount</th>
                        <th>Discounted fee</th>
                        <th>Payable amount</th>
                        <th>Currency</th>
                        <th>Sponsored (%)</th>
                        <th>Cancelled</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${services.map((sv, idx) => html`
                        <tr key=${idx}>
                          <td>${sv.serviceDescription || "Course Fee"}</td>
                          <td className="num">${fmtAmt(sv.fee)}</td>
                          <td className=${`num font-medium ${isNegAmt(sv.discount) ? "text-emerald-700" : ""}`}>${fmtAmt(sv.discount)}</td>
                          <td className="num">${fmtAmt(sv.discountedFee)}</td>
                          <td className="num font-semibold text-[#092b57]">${fmtAmt(sv.payableAmount)}</td>
                          <td className="font-mono">${sv.currency || totalCurrency}</td>
                          <td className="num">${sv.sponsoredPct ? `${fmtAmt(sv.sponsoredPct)}%` : "0%"}</td>
                          <td>${sv.cancelled === "Yes" ? html`<span className="pill pill-red !text-[10px]">Cancelled</span>` : "No"}</td>
                        </tr>
                      `)}
                    </tbody>
                  </table>
                </div>
              `}
              ${(it.payableAmount || it.discountAmount || it.totalAmount) && html`
                <div className="grid grid-cols-3 gap-2">
                  ${fieldRow("Item Payable Amount", fmtAmt(it.payableAmount, totalCurrency), true)}
                  ${fieldRow("Discount Amount", fmtAmt(it.discountAmount || "0", totalCurrency), true, isNegAmt(it.discountAmount) ? "text-emerald-700" : "text-slate-900")}
                  ${fieldRow("Total Amount", fmtAmt(it.totalAmount, totalCurrency), true, "text-[#092b57]")}
                </div>
              `}
            </div>
          `}

          ${regs.length > 1 && html`
            <div className="rounded-[10px] border p-3 space-y-2" style=${{ borderColor: "var(--line)" }}>
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-[12.5px] text-slate-700">Grouped Classes in This SAP Registration (${regs.length})</div>
                ${onSelectRow && html`<span className="text-[10.5px] muted">Click a row to inspect</span>`}
              </div>
              <div className="overflow-x-auto border rounded-[8px]" style=${{ borderColor: "var(--line)" }}>
                <table className="tbl tbl-compact">
                  <thead>
                    <tr>
                      <th>Course & Session</th>
                      <th>Class</th>
                      <th>Status</th>
                      <th>Start Date</th>
                      <th>End Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${regs.map((r, i) => html`
                      <tr
                        key=${i}
                        onClick=${() => onSelectRow && !r.selected && onSelectRow(r)}
                        className=${onSelectRow && !r.selected ? "cursor-pointer hover:bg-blue-50/70 transition-colors" : ""}
                        style=${r.selected ? { background: "var(--bc-blue-50)" } : null}
                      >
                        <td className="font-medium">${r.courseAndSession || "—"}</td>
                        <td>${fmtClsTime(r.className || "—")}</td>
                        <td><${Pill} tone=${bookingStatusTone(r.status)}>${r.status || "—"}</${Pill}></td>
                        <td className="num whitespace-nowrap font-semibold">${r.startDate ? fmtDate(r.startDate) : "—"}</td>
                        <td className="num whitespace-nowrap">${r.endDate ? fmtDate(r.endDate) : "—"}</td>
                      </tr>
                    `)}
                  </tbody>
                </table>
              </div>
            </div>
          `}

          ${regs.length <= 1 && siblingBookings.length > 0 && html`
            <div className="rounded-[10px] border p-3 space-y-2 bg-slate-50/50" style=${{ borderColor: "var(--line)" }}>
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-[12.5px] text-slate-700">Other Bookings Created at the Same Time (${siblingBookings.length})</div>
                ${createdDate && html`<span className="text-[10.5px] font-mono muted">${fmtDate(createdDate)}${createdTime ? ` · ${createdTime}` : ""}</span>`}
              </div>
              <div className="flex flex-wrap gap-1.5">
                ${siblingBookings.map((sb, idx) => html`
                  <button
                    key=${idx}
                    type="button"
                    onClick=${() => onSelectRow && onSelectRow(sb)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] border bg-white hover:border-blue-400 hover:bg-blue-50/40 text-[11.5px] transition-colors"
                  >
                    <span className="font-semibold text-slate-800">${fmtClsTime(sb.className || sb.courseDescription || sb.courseCode)}</span>
                    <${Pill} tone=${bookingStatusTone(sb.status)}>${sb.status || "—"}</${Pill}>
                  </button>
                `)}
              </div>
            </div>
          `}
        </div>

        <div className="px-5 py-3 border-t flex items-center justify-between gap-2 bg-slate-50/70" style=${{ borderColor: "var(--line)" }}>
          <span className="text-[11px] muted flex items-center gap-1.5">
            <${Icon} name="check" size=${13} className="text-emerald-600" />
            Read-only view · SAP registration lock (EZ_COURSE_REG) automatically released
          </span>
          <div className="flex items-center gap-2">
            ${onRebook && canRebook && isCancelledBooking && html`
              <button type="button" className="btn !h-8 !px-3 text-[12px] font-semibold !bg-amber-50 hover:!bg-amber-100 !text-amber-800 !border-amber-300"
                onClick=${() => { onClose(); onRebook(booking); }}>
                <${Icon} name="zap" size=${13} className="text-amber-600" />
                <span>Re-book Slot</span>
              </button>
            `}
            <button type="button" className="btn btn-primary !h-8 !px-4 text-[12px]" onClick=${onClose}>Close</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  global.AppScreens = {
    Toggle,
    PricingPanel,
    PricingScreen,
    PageTitle,
    MappingScreen,
    SettingsModal,
    RegistrationDetailsModal,
  };
})(window);