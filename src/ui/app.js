// ============================================================================
// SAP Student Sales Copilot — App shell & screens
// Data: SapService (live SAP only)
// Rules & pricing: BCKnowledgeBase only. No hardcoded calculations here.
// ============================================================================
(function (global) {
  const React = global.React;
  const { useState, useEffect, useMemo, useRef } = React;
  const { html, Icon, egp, fmtDate, timeAgo, bookingDates, bookingStatusTone, isConsultation, isWaitlistBooking, deriveStudent, breakdown } = global.UIKit;
  const KB = global.BCKnowledgeBase;
  const SAPC = global.SAPClient;
  const Svc = global.SapService;
  const BANKS = KB.PRICING.supportedBanks || []; // configure in bc-kb.js → PRICING.supportedBanks

  const NAV = [
    { id: "lookup", label: "Student Lookup", icon: "home" },
    { id: "pricing", label: "Pricing & Plans", icon: "tag" },
    { id: "mapping", label: "Course Mapping", icon: "swap" },
  ];

  const Pill = ({ tone = "gray", children, icon }) =>
    html`<span className=${`pill pill-${tone}`}>${icon && html`<${Icon} name=${icon} size=${12} strokeWidth=${2.4} />`}${children}</span>`;

  function parseBookingActionMs(b) {
    if (!b) return 0;
    const d = KB.parseFlexibleDate(b.bookingDate);
    const dateMs = d ? d.getTime() : 0;
    if (dateMs > 0) {
      let timeMs = 0;
      const t = String(b.bookingTime || "").trim();
      const m = t.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
      if (m) {
        let hh = parseInt(m[1], 10);
        const mm = parseInt(m[2], 10) || 0;
        const ss = parseInt(m[3], 10) || 0;
        const ap = (m[4] || "").toUpperCase();
        if (ap === "PM" && hh < 12) hh += 12;
        if (ap === "AM" && hh === 12) hh = 0;
        timeMs = ((hh * 3600) + (mm * 60) + ss) * 1000;
      }
      return dateMs + timeMs;
    }
    const startFallback = KB.parseFlexibleDate(b.start || b.begin);
    return startFallback ? startFallback.getTime() : 0;
  }

  // ==========================================================================
  // Pricing hook — shared by Student Lookup
  // ==========================================================================
  function usePricing(dob, model) {
    const [terms, setTerms] = useState(2);
    const [adultCourseId, setAdultCourseId] = useState("bce");
    const [credits, setCredits] = useState(40);
    const [includePT, setIncludePT] = useState(false);
    const [reReg, setReReg] = useState(false);
    const [sibling, setSibling] = useState(false);
    const [plan, setPlan] = useState("6");
    const [bank, setBank] = useState("");
    const [fallbackAgeGroup, setFallbackAgeGroup] = useState("secondary"); // "primary" | "secondary" | "adult"

    // Auto-apply eligibility when the student changes (agent can still override)
    useEffect(() => {
      if (!model) return;
      setIncludePT(model.analysis.ptRequired);
      setReReg(model.isAdult && model.reReg.eligible);
      setSibling(!model.isAdult && model.sibling.eligible);
      if (model.isAdult && /beginner|beg|a0/i.test(model.level || "")) {
        setAdultCourseId("beginner");
      }
    }, [model]);

    const effectiveDob = dob || (fallbackAgeGroup === "primary" ? "2017-01-01" : fallbackAgeGroup === "adult" ? "2000-01-01" : "2012-01-01");
    const isAdult = model ? model.isAdult : (KB.calculateDetailedAge(effectiveDob) || {}).stageCategory === "Adult";
    const q = useMemo(() => {
      if (!effectiveDob || !KB.calculateDetailedAge(effectiveDob)) return null;
      const baseQuote = KB.calculateSingleStudentQuote({
        dob: effectiveDob, programType: "auto", winterTerms: terms, adultCourseId, adultCredits: credits,
        registrationType: isAdult && reReg ? "re-reg" : "new",
        hasSiblingDiscount: !isAdult && sibling, includePlacementTest: includePT,
      });
      if (!baseQuote) return null;

      // Handle Account Balance (Debt vs Credit)
      // Positive balance: customer owes money (debt) -> add to totalCash and installment totals
      // Negative balance: customer has credit -> deduct from totalCash and installment totals
      let debtAmount = 0;
      let creditAmount = 0;
      if (model && model.balance) {
        if (model.balance.isDebt && model.balance.amount > 0) {
          debtAmount = model.balance.amount;
        } else if (model.balance.isCredit && model.balance.amount > 0) {
          creditAmount = model.balance.amount;
        }
      }

      const totalCash = Math.max(0, baseQuote.totalCash + debtAmount - creditAmount);
      const total6M = baseQuote.total6M ? Math.max(0, baseQuote.total6M + debtAmount - creditAmount) : totalCash;
      const total12M = baseQuote.total12M ? Math.max(0, baseQuote.total12M + debtAmount - creditAmount) : totalCash;
      const monthly6M = Math.round(total6M / 6);
      const monthly12M = Math.round(total12M / 12);

      return {
        ...baseQuote,
        debtAmount,
        creditAmount,
        totalCash,
        total6M,
        total12M,
        monthly6M,
        monthly12M,
      };
    }, [effectiveDob, terms, adultCourseId, credits, includePT, reReg, sibling, isAdult, model]);

    return {
      q, isAdult, terms, setTerms, adultCourseId, setAdultCourseId, credits, setCredits,
      includePT, setIncludePT, reReg, setReReg, sibling, setSibling, plan, setPlan, bank, setBank,
      fallbackAgeGroup, setFallbackAgeGroup
    };
  }

  // ==========================================================================
  // Header & Sidebar
  // ==========================================================================
  function Header({ conn, onRefresh, onSettings, onOpenBooking, hasStudent, refreshing, syncStatus }) {
    const tone = conn.state === "connected" ? "green" : conn.state === "error" ? "red" : "gray";
    const label = { connected: "SAP Connected", error: "SAP Error", idle: "SAP Not connected" }[conn.state];
    return html`<header className="app-header h-[52px] shrink-0 flex items-center justify-between px-5 border-b" style=${{ borderColor: "var(--line)" }}>
      <div className="flex items-center gap-3.5">
        <div className="flex items-center gap-2.5">
          <div className="grid grid-cols-2 gap-[3px] shrink-0">${[0, 1, 2, 3].map((i) => html`<span key=${i} className="w-[9px] h-[9px] rounded-full" style=${{ background: "var(--bc-navy)" }}></span>`)}</div>
          <div className="leading-[1.05] font-bold text-[11.5px] tracking-wider" style=${{ color: "var(--bc-navy)" }}>BRITISH<br />COUNCIL</div>
        </div>
        <div className="w-px h-7" style=${{ background: "var(--line)" }}></div>
        <div className="leading-tight">
          <div className="font-bold text-[15px] tracking-tight" style=${{ color: "var(--bc-navy)" }}>Sales Assistant</div>
          <div className="muted text-[11px]">SAP Student Sales Copilot</div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        ${typeof onOpenBooking === "function" && html`
          <button
            type="button"
            onClick=${onOpenBooking}
            className=${`btn ${hasStudent ? "btn-primary" : ""} h-8 px-3 text-[12px] font-semibold flex items-center gap-1.5`}
            title="Open SAP Course Schedules & Registration popup"
          >
            <${Icon} name="calendar" size=${14} />
            <span>Schedules & Registration</span>
          </button>
        `}
        ${(Svc.isExtensionBridgeActive && Svc.isExtensionBridgeActive()) ? html`
          <span className="pill pill-green h-8 px-3 text-[11.5px] font-semibold flex items-center gap-1" title="Direct Chrome Extension Bridge active: Running serverless directly in browser">
            <${Icon} name="zap" size=${13} /> Extension Bridge
          </span>
        ` : (syncStatus && syncStatus.hasCookie && html`
          <span className="pill pill-green h-8 px-3 text-[11.5px] font-semibold" title="Extension is actively syncing cookies from SAP">
            <${Icon} name="zap" size=${13} /> Auto-Sync Active
          </span>
        `)}
        <span title=${conn.message || ""} className=${`pill pill-${tone} h-8 px-3`}>
          <span className="w-1.5 h-1.5 rounded-full" style=${{ background: "currentColor" }}></span>${label}
          ${conn.at && conn.state === "connected" && html`<span className="font-normal opacity-75">· ${timeAgo(conn.at)}</span>`}
        </span>
        <button className="btn btn-icon" title="Refresh SAP session" onClick=${onRefresh} disabled=${refreshing}>
          <${Icon} name="refresh" size=${15} className=${refreshing ? "animate-spin" : ""} />
        </button>
        <button className="btn btn-icon" title="Settings (SAP cookie)" onClick=${onSettings}><${Icon} name="settings" size=${15} /></button>
      </div>
    </header>`;
  }

  function Sidebar({ page, setPage }) {
    const [collapsed, setCollapsed] = useState(false);
    const isCloud = typeof window !== "undefined" && window.location.hostname.includes("pages.dev");
    const item = (n) => html`<button key=${n.id} className=${`nav-item ${page === n.id ? "active" : ""}`} onClick=${() => setPage(n.id)} title=${n.label}>
      <${Icon} name=${n.icon} size=${16} /><span className="nav-label">${n.label}</span></button>`;
    return html`<aside className=${`app-sidebar ${collapsed ? "collapsed" : ""} w-[196px] shrink-0 border-r flex flex-col p-3 gap-1`} style=${{ borderColor: "var(--line)" }}>
      <div className="flex items-center mb-2">
        <button className="sidebar-toggle btn btn-icon text-slate-600" title=${collapsed ? "Expand navigation" : "Collapse navigation"} onClick=${() => setCollapsed((v) => !v)}>
          <${Icon} name=${collapsed ? "chevRight" : "chevLeft"} size=${15} />
        </button>
      </div>
      ${NAV.map(item)}
      <div className="mt-auto px-2 py-1 text-[11.5px] muted flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-green-600"></span>${isCloud ? "Cloudflare" : "Local"}</div>
    </aside>`;
  }

  // ==========================================================================
  // Search
  // ==========================================================================
  function SearchBar({ value, onChange, onSearch, onClear, loading, inputRef }) {
    const det = Svc.detectQuery(value);
    return html`<div>
      <form className="flex items-center gap-2.5" onSubmit=${(e) => { e.preventDefault(); onSearch(); }}>
        <div className="relative flex-1 max-w-[600px]">
          <input
            ref=${inputRef}
            className="input h-[38px] pl-3.5 pr-28 text-[14px]"
            placeholder="Student ID, phone number, or email..."
            autocomplete="off"
            spellcheck=${false}
            data-bwignore="true"
            data-1p-ignore="true"
            data-lpignore="true"
            value=${value}
            onChange=${(e) => onChange(e.target.value)}
            onKeyDown=${(e) => e.key === "Escape" && onClear()}
          />
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            ${det && html`<span className="pill pill-blue !text-[11px] font-semibold">${det.label}</span>`}
            ${value && html`<button type="button" className="w-6 h-6 rounded-[5px] grid place-items-center text-slate-500 hover:text-slate-800 hover:bg-slate-100" title="Clear (Esc)" onClick=${onClear}><${Icon} name="x" size=${13} /></button>`}
          </div>
        </div>
        <button type="submit" className="btn btn-primary h-[38px] px-4 text-[13px]" disabled=${loading || !value.trim()}>
          ${loading
            ? html`<${Icon} name="refresh" size=${15} className="animate-spin" /><span>Searching…</span>`
            : html`<span>Search in SAP</span>`}
        </button>
        <span className="muted text-[11.5px] hidden xl:inline"><kbd>Enter</kbd> search · <kbd>/</kbd> focus · <kbd>Esc</kbd> clear</span>
      </form>
    </div>`;
  }

  function Banner({ tone, icon, title, children, action }) {
    const bg = { red: "var(--red-50)", amber: "var(--amber-50)", blue: "var(--bc-blue-50)" }[tone];
    const fg = { red: "var(--red)", amber: "var(--amber)", blue: "var(--bc-blue)" }[tone];
    return html`<div className="rounded-[10px] px-3 py-2 flex items-center gap-2.5 text-[12.5px]" style=${{ background: bg, color: fg }}>
      <${Icon} name=${icon} /><div className="flex-1"><b className="font-semibold">${title}</b> ${children && html`<span className="opacity-90">${children}</span>`}</div>${action}
    </div>`;
  }

  function ResultsPicker({ results, selectedId, onPick, loading, cache }) {
    if (!results || results.length < 2) return null;
    const names = results.map(r => SAPC.normalizeStudentName(r.fullName || `${r.firstName || ""} ${r.lastName || ""}`));
    const isSameStudent = names.length > 1 && new Set(names).size === 1;

    // Sibling discount only applies if real distinct siblings exist under 18 years
    const hasSiblingDiscount = !isSameStudent && results.some((r) => {
      const ag = KB.calculateDetailedAge(r.dob);
      return ag && ag.years < 18;
    });

    return html`<div className="rounded-[12px] p-3 border shadow-sm space-y-2.5 bg-gradient-to-r from-blue-50/70 via-slate-50 to-indigo-50/50" style=${{ borderColor: "#cbdcf8" }}>
      <div className="flex items-center justify-between px-0.5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="w-5 h-5 rounded-full grid place-items-center bg-blue-600 text-white text-[11px] font-bold">
            ${results.length}
          </span>
          <span className="font-semibold text-[13px] text-slate-800 flex items-center gap-1.5">
            <${Icon} name=${isSameStudent ? "user" : "users"} size=${15} className="text-blue-700" />
            <span>${isSameStudent ? `Same Student Account · ${results.length} Profiles Found` : `Family Account · ${results.length} Students on this Contact`}</span>
          </span>
          <span className=${`pill ${isSameStudent ? "pill-blue" : hasSiblingDiscount ? "pill-green" : "pill-blue"} !text-[11px]`}>
            ${isSameStudent ? "Account with Level Prioritized First" : hasSiblingDiscount ? "10% Sibling Discount Applies" : "Multiple Students"}
          </span>
        </div>
        <span className="muted text-[11.5px] hidden sm:inline">
          ${isSameStudent ? "Click tab to switch between duplicate student accounts" : "Click any child to switch profile & pricing"}
        </span>
      </div>

      <div className=${`grid grid-cols-1 md:grid-cols-2 ${results.length >= 3 ? "lg:grid-cols-3" : "lg:grid-cols-2"} gap-2.5`}>
        ${results.map((r) => {
          const ag = KB.calculateDetailedAge(r.dob);
          const active = r.studentNumber === selectedId;
          const cached = cache && cache[r.studentNumber];
          const cachedHasPrebookedPT = cached && ((cached.profile && cached.profile.hasPrebookedPT) || (cached.bookings || []).some((b) => {
            const desc = `${b.courseCode || ""} ${b.courseDescription || ""} ${b.className || ""}`;
            return /ylcon|adcon|consultation|placement|assessment|\bpt\b/i.test(desc) &&
              /prebook|reserv|pending|wait/i.test(b.status || "") &&
              !/cancel/i.test(b.status || "");
          }));
          const cachedIsEarlyYears = cached && ((cached.profile && cached.profile.isEarlyYears) || Boolean(ag && ag.stageCategory === "YL" && (ag.academicYears <= 5 || ag.years <= 5)));
          const cachedLvl = cached && cached.profile ? cached.profile.level : null;
          const isNoLvl = !cachedIsEarlyYears && !cachedHasPrebookedPT && (cached && cached.profile ? (cached.profile.isNoLevel || (!/no\s*level\s*assigned/i.test(cachedLvl || "") && /no level|راسب|ساقط/i.test(cachedLvl || ""))) : false);

          return html`<button
            key=${r.studentNumber}
            type="button"
            onClick=${() => onPick(r)}
            disabled=${loading && active}
            className=${`text-left p-3 rounded-[10px] border transition-all duration-150 flex items-center justify-between gap-3 ${
              active
                ? "bg-white border-blue-600 shadow-md ring-2 ring-blue-500/20"
                : "bg-white/80 hover:bg-white border-slate-200 hover:border-blue-300 text-slate-600 shadow-xs"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className=${`w-10 h-10 rounded-lg grid place-items-center shrink-0 ${
                  active ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                <${Icon} name="user" size=${18} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className=${`font-bold text-[14px] truncate ${active ? "text-blue-950" : "text-slate-850"}`}>
                    ${SAPC.formatStudentName(r.fullName || `${r.firstName || ""} ${r.lastName || ""}`) || "Student"}
                  </span>
                  ${active && html`<span className="pill pill-blue !text-[10px] !py-0 !px-1.5 font-bold">Active Tab</span>`}
                  ${cachedHasPrebookedPT ? html`
                    <span className="pill pill-amber !text-[10px] !py-0 !px-1.5 font-bold">
                      Pending PT Payment
                    </span>
                  ` : cachedIsEarlyYears ? html`
                    <span className="pill pill-green !text-[10px] !py-0 !px-1.5 font-bold">
                      ${cachedLvl || (ag && (ag.academicYears >= 5 || ag.years >= 5) ? "Early Years 3 (Owls)" : "Early Years 2 (Ducks)")}
                    </span>
                  ` : cachedLvl && html`
                    <span className=${`pill ${isNoLvl ? "pill-red" : /checking/i.test(cachedLvl) ? "pill-blue" : "pill-green"} !text-[10px] !py-0 !px-1.5 font-bold`}>
                      ${isNoLvl ? "No Level (Failed PT)" : cachedLvl}
                    </span>
                  `}
                </div>
                <div className="flex items-center gap-2 text-[11.5px] muted pt-0.5">
                  <span className="font-mono font-medium">ID ${r.studentNumber}</span>
                  <span>·</span>
                  <span>${ag ? `${ag.years}y (${ag.ageGroup ? ag.ageGroup.name : ag.stageCategory})` : r.dob || "—"}</span>
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className=${`text-[11.5px] font-semibold flex items-center gap-1 ${active ? "text-blue-700" : "text-slate-400"}`}>
                ${active ? html`<${Icon} name="check" size=${13} /> Selected` : html`Switch <${Icon} name="chevRight" size=${12} />`}
              </span>
            </div>
          </button>`;
        })}
      </div>
    </div>`;
  }

  // ==========================================================================
  // Student Overview
  // ==========================================================================
  function Fact({ icon, label, children }) {
    return html`<div className="flex items-start gap-2.5 min-w-0">
      <span className="mt-0.5 muted"><${Icon} name=${icon} size=${17} /></span>
      <div className="min-w-0"><div className="label">${label}</div><div className="font-semibold text-[13.5px] truncate">${children}</div></div>
    </div>`;
  }
  const Missing = () => html`<span className="muted font-normal">Not in SAP</span>`;

  // ==========================================================================
  // Reusable Collapsible Section
  // ==========================================================================
  function CollapsibleSection({ id, title, icon, badge, actions, defaultOpen = true, children, className = "" }) {
    const [open, setOpen] = useState(() => {
      if (!id) return defaultOpen;
      try {
        const saved = localStorage.getItem(`sec.${id}`);
        return saved !== null ? saved === "1" : defaultOpen;
      } catch (_) {
        return defaultOpen;
      }
    });
    const toggle = () => {
      setOpen((v) => {
        const next = !v;
        if (id) {
          try { localStorage.setItem(`sec.${id}`, next ? "1" : "0"); } catch (_) {}
        }
        return next;
      });
    };

    return html`<div className=${`card p-3 ${className}`}>
      <div className="flex items-center justify-between gap-2 cursor-pointer select-none" onClick=${toggle}>
        <div className="flex items-center gap-2 font-semibold text-[13px] text-slate-800 flex-wrap">
          ${icon && html`<${Icon} name=${icon} size=${15} className="muted shrink-0" />`}
          <span>${title}</span>
          ${badge}
        </div>
        <div className="flex items-center gap-2" onClick=${(e) => e.stopPropagation()}>
          ${actions}
          <button type="button" className="btn btn-icon !h-6 !w-6" onClick=${toggle} title=${open ? "Collapse section" : "Expand section"}>
            <${Icon} name=${open ? "chevUp" : "chevDown"} size=${14} />
          </button>
        </div>
      </div>
      ${open && html`<div className="mt-2.5 pt-2 border-t" style=${{ borderColor: "var(--line)" }}>${children}</div>`}
    </div>`;
  }

  // Compact academic progression & level-provenance card (used as level popover + in Student Notes)
  function ProgressionCard({ prog, floating, pinned, onClose }) {
    if (!prog) return null;

    const renderAuditStrip = (audit) => {
      if (!audit) return null;
      const items = [
        { k: "SAP Header", v: audit.headerLevel || "—" },
        audit.noteLevel ? { k: "SAP Note", v: `${audit.noteLevel}${audit.noteDate ? ` (${fmtDate(audit.noteDate)})` : ""}`, hi: true } : null,
        audit.recLevel ? { k: "Rec. Level", v: `${audit.recLevel}${audit.recDate ? ` (${fmtDate(audit.recDate)})` : ""}` } : null,
      ].filter(Boolean);
      if (items.length === 0) return null;
      return html`<div className="mt-2 pt-2 border-t flex items-center gap-2 flex-wrap text-[10.5px]" style=${{ borderColor: "var(--line)" }}>
        <span className="muted font-semibold uppercase tracking-wide">Sources:</span>
        ${items.map((it) => html`
          <span key=${it.k} className=${`px-1.5 py-0.5 rounded border ${it.hi ? "bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold" : "bg-white border-slate-200 text-slate-600"}`}>
            <span className="opacity-70">${it.k}:</span> ${it.v}
          </span>
        `)}
      </div>`;
    };

    if (prog.isAdult && prog.isAdultGeneral) {
      return html`<div className=${`rounded-[12px] border p-3.5 text-[12px] ${floating ? "shadow-xl bg-white" : ""}`}
        style=${{ borderColor: "#bfdbfe", background: floating ? "#fff" : "#f5f9ff" }}>
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="pill pill-blue font-bold !text-[11.5px]">Adult General English · ${prog.currentLevel}</span>
            ${prog.activeBceSummary && html`<span className="pill pill-green !text-[10.5px] font-bold">Active: ${prog.activeBceSummary}</span>`}
            ${pinned && html`<span className="pill pill-gray !text-[10px]">Pinned</span>`}
          </div>
          ${floating && onClose && html`<button type="button" className="btn btn-icon !h-6 !w-6" onClick=${onClose} title="Close"><${Icon} name="x" size=${13} /></button>`}
        </div>
        ${prog.advisorNoteEn && html`
          <div className="text-[11.5px] font-medium text-slate-700 leading-relaxed bg-slate-50/80 p-2 rounded-[6px] border border-slate-200/80 mt-1.5 select-text">
            <b>Advisor note:</b> ${prog.advisorNoteEn}
          </div>
        `}
        ${renderAuditStrip(prog.levelAudit)}
      </div>`;
    }

    if (prog.isAdult && prog.isAdultBeginner) {
      const ready = prog.isUpgradeReadyNow;
      const nextLvl = prog.recommendedBookingLevel || prog.nextLevel;
      const begSteps = ["Beg A", "Beg B", "Beg C", "Beg D"];
      if (prog.hasBegENote) begSteps.push("Beg E");
      begSteps.push("A1");
      const enrolledSteps = Array.isArray(prog.enrolledSteps) ? prog.enrolledSteps : [];

      return html`<div className=${`rounded-[12px] border p-3.5 text-[12px] ${floating ? "shadow-xl bg-white" : ""}`}
        style=${{ borderColor: ready ? "#86efac" : "#bfdbfe", background: floating ? "#fff" : ready ? "#f0fdf4" : "#f5f9ff" }}>
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className=${`pill font-bold !text-[11.5px] ${ready ? "pill-green" : "pill-blue"}`}>
              ${ready ? `\u2728 UPGRADE READY \u2192 ${nextLvl}` : `Beginner Roadmap \u00B7 Starts at ${prog.currentLevel}`}
            </span>
            ${pinned && html`<span className="pill pill-gray !text-[10px]">Pinned</span>`}
          </div>
          ${floating && onClose && html`<button type="button" className="btn btn-icon !h-6 !w-6" onClick=${onClose} title="Close"><${Icon} name="x" size=${13} /></button>`}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap mb-2.5">
          <span className="muted text-[11px]">Roadmap:</span>
          ${begSteps.map((step) => {
            const isPassed = prog.passedBookings && prog.passedBookings.some((b) => b.level === step && b.isPassed);
            const enrolledHit = enrolledSteps.find((e) => e.level === step);
            const isBceStep = step === "A1" && Boolean(prog.activeBceSummary);
            const isCurrent = prog.currentLevel === step;
            const isNext = !enrolledHit && !isBceStep && nextLvl && nextLvl.includes(step);
            const cls = isPassed
              ? "bg-green-600 text-white border-green-700"
              : isCurrent && enrolledHit
                ? "bg-blue-600 text-white border-blue-700 shadow-2xs"
                : enrolledHit
                  ? (enrolledHit.isPrebooked ? "bg-amber-100 text-amber-950 border-amber-300" : "bg-sky-100 text-sky-950 border-sky-300")
                  : isBceStep
                    ? "bg-indigo-100 text-indigo-950 border-indigo-300"
                    : isNext
                      ? "bg-amber-50 text-amber-900 border-amber-300 font-bold"
                      : isCurrent
                        ? "bg-blue-100 text-blue-900 border-blue-300"
                        : "bg-white text-slate-400 border-dashed border-slate-300";
            const suffix = isPassed
              ? " \u2713"
              : enrolledHit
                ? `${enrolledHit.termText ? ` (${enrolledHit.termText})` : ""}${enrolledHit.isPrebooked ? " · Pre" : " · Booked"}`
                : isBceStep
                  ? ` (${prog.activeBceSummary})`
                  : isNext
                    ? " (Next)"
                    : "";
            return html`<span key=${step} className=${`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border ${cls}`}>
              ${step}${suffix}
            </span>`;
          })}
        </div>

        <div className="rounded-[8px] p-2.5 bg-slate-50 border flex items-center justify-between gap-2 mb-2" style=${{ borderColor: ready ? "#bbf7d0" : "#dbeafe" }}>
          <div className="flex items-center gap-2">
            <${Icon} name="check" size=${15} className=${ready ? "text-green-700" : "text-blue-700"} />
            <span className="text-[12px] text-slate-700">${enrolledSteps.length > 0 ? "Next unbooked step:" : "Next to book:"}</span>
            <b className="text-[13px]" style=${{ color: "var(--bc-navy)" }}>${nextLvl}</b>
          </div>
          <span className=${`pill ${ready ? "pill-green" : "pill-blue"} !text-[10.5px] font-bold`}>
            ${ready ? "Completed with Success" : enrolledSteps.length > 0 ? `${enrolledSteps.length} Beg${prog.activeBceSummary ? " + BCE" : ""} Active` : "Current Level"}
          </span>
        </div>

        ${prog.advisorNoteEn && html`
          <div className="text-[11.5px] font-medium text-slate-700 leading-relaxed bg-slate-50/80 p-2 rounded-[6px] border border-slate-200/80 mt-1.5 select-text">
            <b>Advisor note:</b> ${prog.advisorNoteEn}
          </div>
        `}
        ${renderAuditStrip(prog.levelAudit)}
      </div>`;
    }

    const ready = prog.isUpgradeReadyNow;
    const nextLvl = prog.recommendedBookingLevel || prog.recommendedLevelToBook;
    const reqTerms = prog.requiredTerms || 4;
    const db = prog.dualBandSummary || null;
    const chip = (label, state) => html`<span key=${label} className=${`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border ${
      state === "done" ? "bg-green-600 text-white border-green-700"
      : state === "summer" ? "bg-teal-600 text-white border-teal-700"
      : state === "pre" ? "bg-amber-100 text-amber-900 border-amber-300"
      : "bg-white text-slate-400 border-dashed border-slate-300"}`}
      title=${state === "done" ? "Completed / confirmed" : state === "pre" ? "Prebooked" : state === "summer" ? "Summer term" : "Not taken yet"}>
      ${label}${state === "done" || state === "summer" ? " \u2713" : state === "pre" ? " (Pre)" : ""}
    </span>`;

    return html`<div className=${`rounded-[12px] border p-3.5 text-[12px] ${floating ? "shadow-xl bg-white" : ""}`}
      style=${{ borderColor: ready ? "#86efac" : "#bfdbfe", background: floating ? "#fff" : ready ? "#f0fdf4" : "#f5f9ff" }}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className=${`pill font-bold !text-[11.5px] ${ready ? "pill-green" : prog.isUpgradeReadyAfterPrebooked ? "pill-amber" : "pill-blue"}`}>
            ${ready ? `\u2728 UPGRADE READY \u2192 ${prog.nextLevel}` : `${db ? `${db.band} Progress` : prog.targetLevel} \u00B7 ${prog.totalEffectiveProjected}/${reqTerms} Terms`}
          </span>
          ${prog.waitlistExcludedCount > 0 && html`
            <span className="pill pill-purple !text-[10px] font-semibold" title="Waiting list registrations await a seat and do not count toward progression">
              ${prog.waitlistExcludedCount} Waitlist (Not Counted)
            </span>
          `}
          ${pinned && html`<span className="pill pill-gray !text-[10px]">Pinned</span>`}
        </div>
        ${floating && onClose && html`<button type="button" className="btn btn-icon !h-6 !w-6" onClick=${onClose} title="Close"><${Icon} name="x" size=${13} /></button>`}
      </div>

      ${db ? html`
        <div className="space-y-1.5 mb-2.5 bg-slate-50/80 border border-slate-200/80 rounded-[8px] p-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
            <span>${db.band} Requirement: 4 ${db.part1.code} + 4 ${db.part2.code} = 8 Terms (→ ${db.nextBandLevel})</span>
            <span className="text-blue-800">${db.totalProjected}/8</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold text-slate-700 w-20">${db.part1.code} (${db.part1.countProjected}/4):</span>
            ${["T1", "T2", "T3", "T4"].map((t) => chip(t, db.part1.winterBooked.includes(t) ? "done" : db.part1.winterProjected.includes(t) ? "pre" : "none"))}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold text-slate-700 w-20">${db.part2.code} (${db.part2.countProjected}/4):</span>
            ${["T1", "T2", "T3", "T4"].map((t) => chip(t, db.part2.winterBooked.includes(t) ? "done" : db.part2.winterProjected.includes(t) ? "pre" : "none"))}
          </div>
          ${(prog.summerProjected && prog.summerProjected.length > 0) && html`
            <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-200/60">
              <span className="text-[11px] font-bold text-teal-800 w-20">Summer (+${db.summerMakeupProjected}):</span>
              ${prog.summerProjected.map((st) => chip(st, prog.summerBooked.includes(st) ? "summer" : "pre"))}
            </div>
          `}
          ${db.summerCanCompensate && html`
            <div className="text-[10.5px] text-teal-800 font-medium">
              ☀️ Missing terms (${db.remainingTotal} remaining) can be made up in the Summer Course.
            </div>
          `}
        </div>
      ` : html`
        <div className="flex items-center gap-1.5 flex-wrap mb-2.5">
          <span className="muted text-[11px]">Terms in ${prog.targetLevel}:</span>
          ${["T1", "T2", "T3", "T4"].map((t) => chip(t, prog.winterBooked.includes(t) ? "done" : prog.winterProjected.includes(t) ? "pre" : "none"))}
          ${(prog.summerProjected || []).map((st) => chip(st, prog.summerBooked.includes(st) ? "summer" : "pre"))}
        </div>
      `}

      <div className="rounded-[8px] p-2.5 bg-slate-50 border flex items-center justify-between gap-2 mb-2" style=${{ borderColor: ready ? "#bbf7d0" : "#dbeafe" }}>
        <div className="flex items-center gap-2">
          <${Icon} name="calendar" size=${15} className=${ready ? "text-green-700" : "text-blue-700"} />
          <span className="text-[12px] text-slate-700">Next to book:</span>
          <b className="text-[13px]" style=${{ color: "var(--bc-navy)" }}>
            ${nextLvl || "\u2014"}${prog.recommendedTermToBook ? ` (${prog.recommendedTermToBook})` : ""}
          </b>
        </div>
        <span className="pill pill-green !text-[10.5px] font-bold">Recommended</span>
      </div>

      ${prog.advisorNoteEn && html`
        <div className="text-[11.5px] font-medium text-slate-700 leading-relaxed bg-slate-50/80 p-2 rounded-[6px] border border-slate-200/80 mt-1.5 select-text">
          <b>Advisor note:</b> ${prog.advisorNoteEn}
        </div>
      `}
      ${renderAuditStrip(prog.levelAudit)}
    </div>`;
  }

  function AccountBalanceCard({ balance, floating, pinned, refreshing, onRefresh, onClose }) {
    const bal = balance || {};
    const payments = useMemo(() => {
      const list = Array.isArray(bal.payments) ? [...bal.payments] : [];
      return list.sort((a, b) => (b.dateNum || 0) - (a.dateNum || 0) || String(b.docNo || "").localeCompare(String(a.docNo || "")));
    }, [bal.payments]);
    const openItems = useMemo(() => {
      const list = Array.isArray(bal.openItems) ? [...bal.openItems] : [];
      return list.sort((a, b) => (KB.parseFlexibleDate(b.dueDate || b.docDate)?.getTime() || 0) - (KB.parseFlexibleDate(a.dueDate || a.docDate)?.getTime() || 0));
    }, [bal.openItems]);
    const lineItems = useMemo(() => {
      const list = Array.isArray(bal.lineItems) ? [...bal.lineItems] : [];
      return list.sort((a, b) => (KB.parseFlexibleDate(b.docDate || b.postingDate || b.dueDate)?.getTime() || 0) - (KB.parseFlexibleDate(a.docDate || a.postingDate || a.dueDate)?.getTime() || 0));
    }, [bal.lineItems]);
    const [viewMode, setViewMode] = useState("payments"); // 'payments' | 'ledger'
    const [copiedDoc, setCopiedDoc] = useState(null);

    const copyDoc = async (docNo) => {
      if (!docNo || docNo === "—") return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(String(docNo));
        }
        setCopiedDoc(docNo);
        setTimeout(() => setCopiedDoc(null), 1400);
      } catch (_) {}
    };

    const borderCol = bal.isCredit ? "#93c5fd" : bal.isDebt ? "#fca5a5" : "#cbd5e1";
    const totalPaidVal = typeof bal.totalPaidNet === "number" ? bal.totalPaidNet : payments.reduce((s, p) => s + (p.netAmount || 0), 0);

    return html`<div
      className=${`rounded-[12px] border p-3.5 text-[12px] ${floating ? "shadow-2xl bg-white" : "bg-white"}`}
      style=${{ borderColor: borderCol }}
    >
      <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b" style=${{ borderColor: "var(--line)" }}>
        <div className="flex items-center gap-2 flex-wrap">
          <${Icon} name="card" size=${15} className=${bal.isCredit ? "text-blue-600" : bal.isDebt ? "text-red-600" : "text-emerald-600"} />
          <b className="text-[13px]" style=${{ color: "var(--bc-navy)" }}>SAP Account Balance & Payments (FPL9)</b>
          <span className=${`pill font-bold !text-[10.5px] ${bal.loading ? "pill-gray" : bal.isCredit ? "pill-blue" : bal.isDebt ? "pill-red" : "pill-green"}`}>
            ${bal.loading
              ? "Loading FPL9…"
              : bal.isCredit
                ? `Credit: ${bal.formatted}`
                : bal.isDebt
                  ? `Debt Due: ${bal.formatted}`
                  : "0 EGP (Settled)"}
          </span>
          ${pinned && html`<span className="pill pill-gray !text-[10px]">Pinned</span>`}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          ${onRefresh && html`
            <button
              type="button"
              className="btn !h-6 !px-2 text-[11px] flex items-center gap-1 font-medium"
              onClick=${(e) => { e.stopPropagation(); onRefresh(); }}
              disabled=${Boolean(refreshing || bal.loading)}
              title="Refresh live Account Balance & Payment History from SAP (FPL9)"
            >
              <${Icon} name="refresh" size=${11} className=${refreshing || bal.loading ? "animate-spin" : ""} />
              <span>${refreshing ? "Refreshing…" : "Refresh"}</span>
            </button>
          `}
          ${floating && onClose && html`
            <button type="button" className="btn btn-icon !h-6 !w-6" onClick=${onClose} title="Close">
              <${Icon} name="x" size=${13} />
            </button>
          `}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2 mb-2.5 text-[11.5px]">
        <div className="p-2 rounded-[8px] bg-emerald-50/70 border border-emerald-200/80">
          <div className="text-[10.5px] text-emerald-800 font-medium">Net Paid (${payments.length})</div>
          <div className="text-[13.5px] font-bold num text-emerald-950 mt-0.5">${egp(Math.max(0, Math.round(totalPaidVal)))}</div>
        </div>
        <div className="p-2 rounded-[8px] bg-slate-50 border border-slate-200/80">
          <div className="text-[10.5px] muted">Total Debit</div>
          <div className="text-[13.5px] font-bold num text-slate-800 mt-0.5">${egp(Math.round(bal.debit || 0))}</div>
        </div>
        <div className="p-2 rounded-[8px] bg-slate-50 border border-slate-200/80">
          <div className="text-[10.5px] muted">Total Credit</div>
          <div className="text-[13.5px] font-bold num text-slate-800 mt-0.5">${egp(Math.round(bal.credit || 0))}</div>
        </div>
        <div className=${`p-2 rounded-[8px] border ${bal.isCredit ? "bg-blue-50 border-blue-200 text-blue-950" : bal.isDebt ? "bg-red-50 border-red-200 text-red-950" : "bg-slate-50 border-slate-200/80 text-slate-900"}`}>
          <div className="text-[10.5px] font-medium opacity-80">Open Balance</div>
          <div className="text-[13.5px] font-bold num mt-0.5">${bal.formatted || "0 EGP"}</div>
        </div>
      </div>

      ${openItems.length > 0 && html`
        <div className=${`mb-2.5 p-2 rounded-[8px] border text-[11.5px] ${bal.isDebt ? "bg-red-50/80 border-red-200 text-red-950" : bal.isCredit ? "bg-blue-50/80 border-blue-200 text-blue-950" : "bg-amber-50/70 border-amber-200 text-amber-950"}`}>
          <div className="font-bold text-[11px] uppercase tracking-wider mb-1 flex items-center justify-between">
            <span>Open / Un-cleared Items (${openItems.length})</span>
            <span>Net Open: ${bal.formatted || "0 EGP"}</span>
          </div>
          <div className="space-y-1 max-h-[110px] overflow-y-auto scroll-thin pr-1">
            ${openItems.map((it, idx) => html`
              <div key=${idx} className="flex items-center justify-between gap-2 bg-white/85 px-2 py-1 rounded border border-black/5 text-[11px]">
                <div className="min-w-0 truncate">
                  <b className="text-slate-800">${it.classCourse || it.feeText || "Open Item"}</b>
                  ${it.feeText && it.classCourse && html`<span className="muted"> · ${it.feeText}</span>`}
                  ${it.dueDate && html`<span className="muted num"> · Due ${fmtDate(it.dueDate)}</span>`}
                </div>
                <span className=${`font-mono font-bold shrink-0 ${it.open < 0 ? "text-blue-700" : "text-red-700"}`}>
                  ${it.open < 0 ? `-${egp(Math.abs(it.open))}` : `+${egp(it.open)}`}
                </span>
              </div>
            `)}
          </div>
        </div>
      `}

      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="inline-flex rounded-[7px] p-0.5 bg-slate-100 border border-slate-200 text-[11px]">
          <button
            type="button"
            className=${`px-2.5 py-1 rounded-[5px] font-semibold transition-all cursor-pointer ${viewMode === "payments" ? "bg-white text-blue-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"}`}
            onClick=${() => setViewMode("payments")}
          >
            Payments (${payments.length})
          </button>
          <button
            type="button"
            className=${`px-2.5 py-1 rounded-[5px] font-semibold transition-all cursor-pointer ${viewMode === "ledger" ? "bg-white text-blue-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"}`}
            onClick=${() => setViewMode("ledger")}
          >
            All Ledger Rows (${lineItems.length})
          </button>
        </div>
        ${floating && !pinned && html`<span className="text-[10.5px] muted">Click Balance pill to pin open</span>`}
      </div>

      ${bal.loading ? html`
        <div className="py-5 text-center muted flex items-center justify-center gap-2 text-[12px]">
          <${Icon} name="refresh" size=${14} className="animate-spin" />
          <span>Reading live FPL9 Account Balance & Payments from SAP…</span>
        </div>
      ` : viewMode === "payments" ? (
        payments.length === 0 ? html`
          <div className="py-4 px-3 rounded-[8px] bg-slate-50 border border-slate-200/80 text-center text-[12px] muted">
            ${bal.noPostingsYet
              ? "No financial postings or payments recorded in SAP (FPL9) for this student yet."
              : "No payment receipts found on this student's SAP account."}
          </div>
        ` : html`
          <div className="space-y-1.5 max-h-[250px] overflow-y-auto scroll-thin pr-1">
            ${payments.map((p, idx) => html`
              <div key=${`${p.docNo}_${idx}`} className="p-2 rounded-[8px] border border-slate-200 bg-slate-50/60 hover:bg-blue-50/40 transition-colors">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className=${`font-bold num text-[13px] ${p.isRefund ? "text-red-700" : "text-emerald-800"}`}>
                      ${p.isRefund ? `Refund: -${p.formattedAmount}` : p.formattedAmount}
                    </span>
                    <span className="pill pill-blue !text-[10px] !py-0 font-semibold">${p.methodLabel}</span>
                    ${p.isUnallocatedCredit && html`<span className="pill pill-amber !text-[10px] !py-0 font-bold">Open Credit</span>`}
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    ${p.postedDate && html`<span className="font-semibold text-slate-700 num">📅 ${fmtDate(p.postedDate)}</span>`}
                    ${p.docNo && p.docNo !== "—" && html`
                      <button
                        type="button"
                        className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 hover:text-blue-700 hover:border-blue-300 cursor-pointer"
                        onClick=${() => copyDoc(p.docNo)}
                        title="Click to copy SAP Payment Document #"
                      >
                        ${copiedDoc === p.docNo ? "Copied ✓" : `Doc #${p.docNo}`}
                      </button>
                    `}
                  </div>
                </div>
                <div className="mt-1 text-[11px] text-slate-700 leading-snug">
                  ${p.courses && p.courses.length > 0
                    ? p.courses.map((c, ci) => html`
                        <span key=${ci} className="inline-block mr-1.5 mb-0.5 px-1.5 py-0.5 rounded bg-white border border-slate-200/90 text-[10.5px] font-medium text-slate-800">
                          ${c}
                        </span>
                      `)
                    : html`<span className="muted">Payment on Account</span>`}
                </div>
              </div>
            `)}
          </div>
        `
      ) : (
        lineItems.length === 0 ? html`
          <div className="py-4 px-3 rounded-[8px] bg-slate-50 border border-slate-200/80 text-center text-[12px] muted">
            No FPL9 line items recorded for this student.
          </div>
        ` : html`
          <div className="max-h-[250px] overflow-auto scroll-thin border border-slate-200 rounded-[8px]">
            <table className="tbl w-full text-[11px]">
              <thead>
                <tr>
                  <th>Posted</th>
                  <th>Class / Course</th>
                  <th>Type</th>
                  <th className="text-right">Debit</th>
                  <th className="text-right">Credit</th>
                  <th className="text-right">Open</th>
                  <th>Doc #</th>
                </tr>
              </thead>
              <tbody>
                ${lineItems.map((it, idx) => html`
                  <tr key=${idx} className=${it.isPaymentLine ? "bg-emerald-50/40" : Math.abs(it.open) >= 0.01 ? "bg-amber-50/50" : ""}>
                    <td className="num whitespace-nowrap">${it.postedDate ? fmtDate(it.postedDate) : "—"}</td>
                    <td className="max-w-[170px] truncate" title=${it.classCourse || ""}>${it.classCourse || "—"}</td>
                    <td className="whitespace-nowrap">
                      <span className=${`pill !text-[9.5px] !py-0 ${it.isPaymentLine ? "pill-green" : /disc/i.test(it.feeText || it.subTrans) ? "pill-blue" : "pill-gray"}`}>
                        ${it.feeText || it.subTrans || it.docType || "Item"}
                      </span>
                    </td>
                    <td className="num text-right whitespace-nowrap">${it.debit ? it.debit.toLocaleString("en-US") : "—"}</td>
                    <td className="num text-right whitespace-nowrap text-emerald-800 font-medium">${it.credit ? it.credit.toLocaleString("en-US") : "—"}</td>
                    <td className=${`num text-right whitespace-nowrap font-semibold ${it.open < 0 ? "text-blue-700" : it.open > 0 ? "text-red-700" : "muted"}`}>
                      ${Math.abs(it.open) >= 0.01 ? (it.open < 0 ? `-${Math.abs(it.open).toLocaleString("en-US")}` : `+${it.open.toLocaleString("en-US")}`) : "0"}
                    </td>
                    <td className="font-mono text-[10px] whitespace-nowrap">${it.docNo || "—"}</td>
                  </tr>
                `)}
              </tbody>
            </table>
          </div>
        `
      )}
    </div>`;
  }

  function StudentOverview({ profile, m, source, fetchedAt, bookingOpen, onToggleBooking, onOpenPricing, onRefreshBalance, balanceRefreshing }) {
    const discount = m.reReg.eligible && m.reReg.appliesTo
      ? { tone: "green", text: "10% Re-registration" }
      : m.sibling.eligible ? { tone: "green", text: "10% Sibling" }
      : { tone: "blue", text: "Bundle (2+ terms)" };
    const phoneStr = [profile.phonePrefix, profile.phone].filter(Boolean).join(" ") || profile.phone || "";
    const emailStr = profile.email || "";
    const [collapsed, setCollapsed] = useState(() => {
      try { return localStorage.getItem("ov.collapsed") === "1"; } catch (_) { return false; }
    });
    const [progPinned, setProgPinned] = useState(false);
    const [progHover, setProgHover] = useState(false);
    const progTimerRef = useRef(null);
    const [balPinned, setBalPinned] = useState(false);
    const [balHover, setBalHover] = useState(false);
    const balTimerRef = useRef(null);
    const [copyStep, setCopyStep] = useState(null);

    const openProgHover = () => {
      if (progTimerRef.current) {
        clearTimeout(progTimerRef.current);
        progTimerRef.current = null;
      }
      setProgHover(true);
    };
    const closeProgHover = () => {
      if (progTimerRef.current) clearTimeout(progTimerRef.current);
      progTimerRef.current = setTimeout(() => setProgHover(false), 160);
    };

    const openBalHover = () => {
      if (balTimerRef.current) {
        clearTimeout(balTimerRef.current);
        balTimerRef.current = null;
      }
      setBalHover(true);
    };
    const closeBalHover = () => {
      if (balTimerRef.current) clearTimeout(balTimerRef.current);
      balTimerRef.current = setTimeout(() => setBalHover(false), 160);
    };

    useEffect(() => {
      try { localStorage.setItem("ov.collapsed", collapsed ? "1" : "0"); } catch (_) {}
    }, [collapsed]);
    useEffect(() => {
      setProgPinned(false);
      setProgHover(false);
      setBalPinned(false);
      setBalHover(false);
    }, [profile.studentId]);

    const showBal = Boolean(balPinned || balHover);

    const prog = m.progression && (
      m.progression.isAdult ||
      (!m.isAdult && (m.progression.bookedTermsList.length > 0 || m.progression.prebookedTermsList.length > 0 || m.progression.overriddenByNewerRecord || (m.progression.levelAudit && m.progression.levelAudit.noteLevel)))
    ) ? m.progression : (m.progression && m.progression.ageTransition ? m.progression : null);
    const showProg = Boolean(prog && (progPinned || progHover));

    // Sequential copy: ID → Email → Phone → Name
    // Each written to clipboard with 650ms delay so Windows Clipboard History (Win+V) records all 4 items distinctly!
    const copySequence = async () => {
      const rawName = SAPC.formatStudentName(profile.fullName) || profile.fullName || "";
      const rawId = String(profile.studentId || "").trim();
      const rawEmail = String(profile.email || "").trim();
      const rawPhone = String(profile.phone || phoneStr).trim();

      const items = [
        { label: "ID", text: rawId },
        { label: "Email", text: rawEmail },
        { label: "Phone", text: rawPhone },
        { label: "Name", text: rawName },
      ].filter((x) => x.text);

      if (!items.length) return;

      const writeClip = async (txt) => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(txt);
        } else {
          const ta = document.createElement("textarea");
          ta.value = txt;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          document.body.removeChild(ta);
        }
      };

      for (let i = 0; i < items.length; i++) {
        try {
          await writeClip(items[i].text);
        } catch (_) {}
        setCopyStep(`${items[i].label} (${i + 1}/${items.length})`);
        if (i < items.length - 1) {
          await new Promise((r) => setTimeout(r, 650));
        }
      }
      setCopyStep("Done \u2713 (Win+V)");
      setTimeout(() => setCopyStep(null), 2500);
    };

    const copySingle = async (label, val) => {
      if (!val) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(String(val).trim());
        }
        setCopyStep(`Copied ${label} \u2713`);
        setTimeout(() => setCopyStep(null), 1500);
      } catch (_) {}
    };

    return html`<section className="card px-4 py-3 relative">
      ${collapsed ? html`
        <div className="flex items-center justify-between gap-3 min-h-[38px]">
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <div className="w-8 h-8 rounded-lg grid place-items-center shrink-0" style=${{ background: "var(--bc-blue-50)", color: "var(--bc-blue)" }}>
              <${Icon} name="user" size=${17} />
            </div>
            <div className="font-semibold text-[14.5px] truncate" style=${{ color: "var(--bc-navy)" }}>
              ${SAPC.formatStudentName(profile.fullName) || "\u2014"}
            </div>
            <span title=${m.status.reason}><${Pill} tone=${m.status.tone}>${m.status.label}</${Pill}></span>
            <button type="button" className="pill pill-gray !text-[11px] font-mono cursor-pointer hover:bg-slate-200 transition-colors"
              onClick=${() => copySingle("ID", profile.studentId)} title="Click to copy ID">
              ID ${profile.studentId}
            </button>
            ${m.balance && (m.balance.isCredit || m.balance.isDebt) && html`
              <span className=${`pill ${m.balance.isCredit ? "pill-blue" : "pill-red"} !text-[11px] font-medium`}>
                ${m.balance.isCredit ? `Credit: ${m.balance.formatted}` : `Debt: ${m.balance.formatted}`}
              </span>
            `}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button type="button" className=${`btn ${copyStep ? "btn-success" : ""} !h-7 !px-2.5 text-[11.5px] flex items-center gap-1.5 font-medium`}
              onClick=${copySequence} disabled=${!!copyStep}
              title="Copy ID, Email, Phone, Name sequentially into clipboard history (Win+V)">
              <${Icon} name=${copyStep && copyStep.includes("Done") ? "check" : "copy"} size=${13} />
              <span>${copyStep || "Copy info (ID, Email, Phone, Name)"}</span>
            </button>
            <button type="button" className="btn btn-icon !h-7 !w-7" onClick=${() => setCollapsed(false)} title="Expand full student details">
              <${Icon} name="chevDown" size=${15} />
            </button>
          </div>
        </div>
      ` : html`
        <div>
          <div className="flex items-center justify-between gap-4 pb-2 border-b" style=${{ borderColor: "var(--line)" }}>
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[10px] grid place-items-center shrink-0" style=${{ background: "var(--bc-blue-50)", color: "var(--bc-blue)" }}>
                <${Icon} name="user" size=${20} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <div className="font-semibold text-[16px] truncate" style=${{ color: "var(--bc-navy)" }}>${SAPC.formatStudentName(profile.fullName) || "\u2014"}</div>
                  <span title=${m.status.reason}><${Pill} tone=${m.status.tone}>${m.status.label}</${Pill}></span>
                  <button type="button" className="pill pill-gray !text-[11px] font-mono cursor-pointer hover:bg-slate-200 transition-colors"
                    onClick=${() => copySingle("ID", profile.studentId)} title="Click to copy ID">
                    ID ${profile.studentId}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button type="button" className=${`btn ${copyStep ? "btn-success" : ""} !h-7 !px-2.5 text-[11.5px] flex items-center gap-1.5 font-semibold`}
                onClick=${copySequence} disabled=${!!copyStep}
                title="Copy ID, Email, Phone, Name sequentially into clipboard history (Win+V)">
                <${Icon} name=${copyStep && copyStep.includes("Done") ? "check" : "copy"} size=${13} />
                <span>${copyStep || "Copy info (ID, Email, Phone, Name)"}</span>
              </button>
              <button type="button" className="btn btn-icon !h-7 !w-7" onClick=${() => setCollapsed(true)} title="Collapse details">
                <${Icon} name="chevUp" size=${15} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-[1fr_1.4fr_1.4fr_1fr] gap-4 py-3 border-b" style=${{ borderColor: "var(--line)" }}>
            <${Fact} icon="calendar" label="Date of Birth">${profile.dob ? fmtDate(profile.dob) : html`<${Missing} />`}</${Fact}>
            <${Fact} icon="users" label=${m.isAdult ? "Age" : `Academic Age (1 Sep ${m.age ? m.age.cutoffYear : ""})`}>
              ${m.age ? html`<span>${m.isAdult ? m.age.years : m.age.academicYears} years <span className="pill pill-blue ml-1">${m.isAdult ? "Adult 18+" : m.age.ageGroup ? m.age.ageGroup.name : "Under 4"}</span></span>` : html`<${Missing} />`}
            </${Fact}>

            <div className="relative">
              <${Fact} icon="cap" label="Current Level">
                ${m.isEarlyYears ? html`
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <b className="text-emerald-950 font-bold">${m.level}</b>
                      <span className="pill pill-green font-bold !text-[10px] !py-0.5">Direct Placement (No PT)</span>
                    </div>
                    <div className="text-[11.5px] text-emerald-800 font-medium mt-0.5">
                      Direct age-based placement — no Placement Test required
                    </div>
                  </div>
                ` : m.hasPrebookedPT ? html`
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-amber-950">Pending PT Payment</span>
                      <span className="pill pill-amber font-bold !text-[10px] !py-0.5">Unpaid (200 EGP)</span>
                    </div>
                    <div className="text-[11.5px] text-amber-800 font-medium mt-0.5">
                      Payment required (200 EGP) — level will be assigned after payment & test completion
                    </div>
                  </div>
                ` : !m.level ? html`
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-slate-600">No level assigned</span>
                      ${m.analysis && m.analysis.hasCompletedPTWithoutLevel
                        ? html`<span className="pill pill-amber font-bold !text-[10px] !py-0.5">PT Done · No Level in SAP</span>`
                        : html`<span className="pill pill-amber font-bold !text-[10px] !py-0.5">Unplaced · PT Required</span>`}
                    </div>
                    ${m.analysis && m.analysis.hasCompletedPTWithoutLevel && html`
                      <div className="text-[11.5px] text-amber-800 font-medium mt-0.5">
                        Consultation completed in SAP, but no level is recorded in Notes or Profile
                      </div>
                    `}
                  </div>
                ` : html`
                  <div className="flex items-center gap-1.5 flex-wrap">
                    ${(() => {
                      const hasNextStepResult = Boolean(
                        prog &&
                        m.isAdult &&
                        prog.isAdultBeginner &&
                        prog.recommendedBookingLevel &&
                        prog.recommendedBookingLevel !== m.level
                      );
                      const primaryDisplayLevel = hasNextStepResult ? prog.recommendedBookingLevel : m.level;
                      return html`
                        <b
                          className=${prog ? "cursor-pointer hover:text-blue-700 transition-colors" : ""}
                          onClick=${() => prog && setProgPinned((v) => !v)}
                          onMouseEnter=${() => prog && openProgHover()}
                          onMouseLeave=${() => prog && closeProgHover()}
                          title=${hasNextStepResult ? `Next level: ${primaryDisplayLevel} (Started at ${m.level}) — Hover or click for full roadmap` : ""}
                        >
                          ${primaryDisplayLevel || html`<${Missing} />`}
                        </b>
                      `;
                    })()}
                    ${prog && !m.isAdult && html`
                      <button
                        type="button"
                        className=${`pill ${prog.isUpgradeReadyNow ? "pill-green" : prog.isUpgradeReadyAfterPrebooked ? "pill-amber" : "pill-blue"} cursor-pointer hover:shadow-sm transition-all flex items-center gap-1 !py-0.5 !px-2 font-bold`}
                        onClick=${() => setProgPinned((v) => !v)}
                        onMouseEnter=${openProgHover}
                        onMouseLeave=${closeProgHover}
                        title="Click to pin or hover to preview progression details"
                      >
                        <span>${prog.isUpgradeReadyNow
                          ? `\u2191 Book Next: ${prog.recommendedBookingLevel || prog.nextLevel}`
                          : prog.isUpgradeReadyAfterPrebooked
                          ? `${prog.totalEffectiveProjected}/${prog.requiredTerms || 4} Terms (\u2192 ${prog.nextLevel})`
                          : prog.dualBandSummary
                          ? `${prog.totalEffectiveProjected}/8 Terms (${prog.dualBandSummary.part1.code}: ${prog.dualBandSummary.part1.countProjected}/4 · ${prog.dualBandSummary.part2.code}: ${prog.dualBandSummary.part2.countProjected}/4)`
                          : `${prog.totalEffectiveProjected}/4 Terms`}</span>
                        <${Icon} name="chevDown" size=${11} />
                      </button>
                    `}
                    ${m.needsNewPTDueToInactivity && html`
                      <span className="pill pill-red font-bold !text-[10px] !py-0.5" title=${m.pt.detail}>
                        Expired (6M+ Gap) · New PT Required
                      </span>
                    `}
                    ${prog && m.isAdult && prog.isAdultBeginner && prog.isUpgradeReadyNow && html`
                      <button
                        type="button"
                        className="pill pill-green cursor-pointer hover:shadow-sm transition-all flex items-center gap-1 !py-0.5 !px-2 font-bold"
                        onClick=${() => setProgPinned((v) => !v)}
                        onMouseEnter=${openProgHover}
                        onMouseLeave=${closeProgHover}
                        title="Completed with Success — Hover or click to view Beginner progression details"
                      >
                        <span>Passed ${m.level} ✓ · Details</span>
                        <${Icon} name="chevDown" size=${11} />
                      </button>
                    `}
                    ${prog && m.isAdult && prog.isAdultBeginner && !prog.isUpgradeReadyNow && prog.activeBooking && html`
                      <button
                        type="button"
                        className="pill pill-blue cursor-pointer hover:shadow-sm transition-all flex items-center gap-1 !text-[10px] !py-0.5 !px-2 font-bold"
                        onClick=${() => setProgPinned((v) => !v)}
                        onMouseEnter=${openProgHover}
                        onMouseLeave=${closeProgHover}
                        title="Hover or click to view full Beginner + BCE bundle roadmap & level sources"
                      >
                        <span>Enrolled: ${prog.activeLevelsSummary || prog.activeBooking.level || prog.currentLevel}${prog.activeBceSummary ? ` + ${prog.activeBceSummary}` : ""}</span>
                        <${Icon} name="chevDown" size=${10} />
                      </button>
                    `}
                    ${prog && m.isAdult && prog.isAdultGeneral && html`
                      <button
                        type="button"
                        className="pill pill-blue cursor-pointer hover:shadow-sm transition-all flex items-center gap-1 !text-[10px] !py-0.5 !px-2 font-semibold"
                        onClick=${() => setProgPinned((v) => !v)}
                        onMouseEnter=${openProgHover}
                        onMouseLeave=${closeProgHover}
                        title="Hover or click to view level source details"
                      >
                        <span>${prog.activeBceSummary ? `Active: ${prog.activeBceSummary}` : "Level Info"}</span>
                        <${Icon} name="chevDown" size=${10} />
                      </button>
                    `}
                    ${prog && prog.overriddenByNewerRecord && html`
                      <span className="pill pill-amber font-bold !text-[10px] !py-0.5" title=${`Updated by newer ${prog.overriddenByNewerRecord.source} on ${prog.overriddenByNewerRecord.dateStr}`}>
                        Latest ${prog.overriddenByNewerRecord.source} (${prog.overriddenByNewerRecord.dateStr})
                      </span>
                    `}
                    ${prog && prog.ageTransition && html`
                      <span className="pill pill-amber font-bold !text-[10px] !py-0.5 flex items-center gap-1" title=${prog.ageTransition.transitionReasonEn}>
                        <span>🎂 Age Shift: ${prog.ageTransition.targetStageName}</span>
                      </span>
                    `}
                    ${!prog && profile.latestRecLevel && html`<span className="pill pill-green !text-[10px] !py-0">from Rec. Level</span>`}
                    ${profile.detectedLevelFromNotes && !/^A0$|\(A0\)/i.test(profile.detectedLevelFromNotes) && /Note/i.test(m.levelSource || "") && html`
                      <span className="pill pill-green !text-[10px] !py-0.5 font-semibold" title=${`Level extracted from SAP Notes (${profile.detectedLevelDate || "Advising"})`}>
                        from SAP Note${profile.detectedLevelDate ? ` (${fmtDate(profile.detectedLevelDate)})` : ""}
                      </span>
                    `}
                  </div>
                `}
              </${Fact}>

              ${showProg && html`
                <div
                  className="absolute left-0 top-full mt-1.5 z-40 w-[420px] max-w-[95vw]"
                  onMouseEnter=${openProgHover}
                  onMouseLeave=${closeProgHover}
                >
                  <${ProgressionCard}
                    prog=${prog}
                    floating=${true}
                    pinned=${progPinned}
                    onClose=${() => { setProgPinned(false); setProgHover(false); }}
                  />
                </div>
              `}
            </div>

            <${Fact} icon="pin" label="Teaching Centre">${m.centre || html`<${Missing} />`}</${Fact}>
          </div>

          <div className="flex items-center gap-6 py-2 text-[12px] text-slate-700 flex-wrap">
            ${phoneStr && html`
              <button type="button" className="flex items-center gap-1.5 font-mono hover:text-blue-700 cursor-pointer text-left"
                onClick=${() => copySingle("Phone", profile.phone || phoneStr)} title="Click to copy phone">
                <${Icon} name="phone" size=${12} className="muted" />
                <span>${phoneStr}</span>
                <${Icon} name="copy" size=${11} className="muted opacity-60" />
              </button>
            `}
            ${emailStr && html`
              <button type="button" className="flex items-center gap-1.5 truncate max-w-[240px] hover:text-blue-700 cursor-pointer text-left"
                onClick=${() => copySingle("Email", emailStr)} title=${`Click to copy email: ${emailStr}`}>
                <${Icon} name="mail" size=${12} className="muted shrink-0" />
                <span className="truncate">${emailStr}</span>
                <${Icon} name="copy" size=${11} className="muted opacity-60 shrink-0" />
              </button>
            `}
          </div>

          ${m.isEarlyYears ? null : m.hasPrebookedPT ? html`
            <div className="mt-2 p-2.5 rounded-[8px] flex items-center justify-between gap-2 flex-wrap text-[12px] border bg-amber-50/90 border-amber-300 text-amber-950">
              <div className="flex items-center gap-2 flex-wrap">
                <${Icon} name="alert" size=${16} className="text-amber-600 shrink-0" />
                <span>
                  <b>Placement Test Prebooked (${(m.prebookedPT && (m.prebookedPT.courseDescription || m.prebookedPT.className)) || "Online/Phone Consultation"}):</b>
                  ${m.prebookedPT && m.prebookedPT.actualStartDate ? html`
                    <span className="inline-flex items-center gap-1.5 mx-1.5 px-2 py-0.5 rounded bg-white border border-amber-300 font-mono font-bold text-slate-900">
                      <span>📅 ${fmtDate(m.prebookedPT.actualStartDate)}</span>
                      ${m.prebookedPT.appointmentTimeSlot && html`<span className="text-blue-800">· 🕒 ${(SAPC.formatClassTime12h || ((x) => x))(m.prebookedPT.appointmentTimeSlot)}</span>`}
                    </span>
                  ` : " "}
                  Placement Test is prebooked and awaiting payment (200 EGP) — level will be assigned after payment and completing the test.
                </span>
              </div>
              <span className="pill pill-amber shrink-0 font-bold">Unpaid · Awaiting Payment (200 EGP)</span>
            </div>
          ` : m.isNoLevel ? html`
            <div className="mt-2 p-2.5 rounded-[8px] flex items-center justify-between text-[12px] border" style=${{ background: "var(--red-50)", borderColor: "#fecaca", color: "#991b1b" }}>
              <div className="flex items-center gap-2">
                <${Icon} name="alert" size=${16} className="text-red-600 shrink-0" />
                <span><b>Placement result: No Level (did not pass):</b> recorded in SAP notes. Direct booking is blocked; student must rebook the placement test (200 EGP).</span>
              </div>
              <span className="pill pill-red shrink-0">Retest required</span>
            </div>
          ` : m.needsNewPTDueToInactivity ? html`
            <div className="mt-2 p-2.5 rounded-[8px] flex items-center justify-between gap-2 flex-wrap text-[12px] border" style=${{ background: "var(--red-50)", borderColor: "#fecaca", color: "#991b1b" }}>
              <div className="flex items-center gap-2">
                <${Icon} name="alert" size=${16} className="text-red-600 shrink-0" />
                <span>
                  <b>New Placement Test Required (6+ Months Since Last Attendance):</b>{" "}
                  Last attended course (${(m.lastAttendedCourse && (m.lastAttendedCourse.courseDescription || m.lastAttendedCourse.className || m.lastAttendedCourse.courseCode)) || "Course"}) ended on <b>${fmtDate(m.lastAttendedEndDate)}</b> (${m.monthsSinceLastCourseEnd} month${m.monthsSinceLastCourseEnd === 1 ? "" : "s"} ago). Because 6 months or more have passed, a new Placement Test (200 EGP) is required before enrolling.
                </span>
              </div>
              <span className="pill pill-red shrink-0 font-bold">New PT Required (200 EGP)</span>
            </div>
          ` : null}
          ${m.balance && m.balance.isCredit && html`
            <div className="mt-2 p-2.5 rounded-[8px] flex items-center justify-between text-[12px] border" style=${{ background: "var(--bc-blue-50)", borderColor: "#93c5fd", color: "#1e40af" }}>
              <div className="flex items-center gap-2">
                <${Icon} name="check" size=${16} className="text-blue-600 shrink-0" />
                <span><b>Student credit balance (${m.balance.formatted}):</b> remaining credit in SAP (FPL9) can be applied to bookings or refunded.</span>
              </div>
              <span className="pill pill-blue shrink-0 font-bold">Credit: ${m.balance.formatted}</span>
            </div>
          `}
          ${m.balance && m.balance.isDebt && html`
            <div className="mt-2 p-2.5 rounded-[8px] flex items-center justify-between text-[12px] border" style=${{ background: "var(--red-50)", borderColor: "#fecaca", color: "#991b1b" }}>
              <div className="flex items-center gap-2">
                <${Icon} name="alert" size=${16} className="text-red-600 shrink-0" />
                <span><b>Outstanding balance owed (${m.balance.formatted}):</b> unpaid balance in SAP (FPL9) is added automatically to the total.</span>
              </div>
              <span className="pill pill-red shrink-0 font-bold">Debt: ${m.balance.formatted}</span>
            </div>
          `}

          <div className="mt-2.5 pt-2 border-t flex items-center gap-5 text-[12px] flex-wrap" style=${{ borderColor: "var(--line)" }}>
            <div className="flex items-center gap-1.5" title=${m.pt.detail}>
              <${Icon} name="clipboard" className="muted" size=${14} /><span className="muted">PT:</span><${Pill} tone=${m.pt.tone}>${m.pt.label}</${Pill}>
            </div>
            <div className="flex items-center gap-1.5" title=${`Re-reg: ${m.reReg.reason}. Sibling: ${m.sibling.reason}`}>
              <${Icon} name="tag" className="muted" size=${14} /><span className="muted">Discount:</span><${Pill} tone=${discount.tone}>${discount.text}</${Pill}>
            </div>
            <div
              className="relative flex items-center gap-1.5"
              onMouseEnter=${openBalHover}
              onMouseLeave=${closeBalHover}
            >
              <${Icon} name="card" className="muted" size=${14} /><span className="muted">Balance:</span>
              <button
                type="button"
                onClick=${() => setBalPinned((v) => !v)}
                className="inline-flex items-center gap-1 cursor-pointer hover:opacity-90 transition-opacity"
                title="Hover to preview all SAP payments & FPL9 ledger, or click to pin open"
              >
                <${Pill} tone=${m.balance.loading ? "gray" : m.balance.isCredit ? "blue" : m.balance.isDebt ? "red" : "green"}>
                  <span>
                    ${m.balance.loading
                      ? "Checking FPL9…"
                      : m.balance.isCredit
                        ? `${m.balance.formatted} (Credit)`
                        : m.balance.isDebt
                          ? `${m.balance.formatted} (Debt)`
                          : "0 EGP (Settled)"}
                  </span>
                  ${!m.balance.loading && Array.isArray(m.balance.payments) && m.balance.payments.length > 0 && html`
                    <span className="opacity-80 text-[10px] font-bold ml-1">· ${m.balance.payments.length} ${m.balance.payments.length === 1 ? "payment" : "payments"}</span>
                  `}
                  <${Icon} name="chevDown" size=${11} className="ml-0.5" />
                </${Pill}>
              </button>

              ${showBal && html`
                <div
                  className="absolute left-0 top-full mt-2 z-50 w-[540px] max-w-[92vw]"
                  onMouseEnter=${openBalHover}
                  onMouseLeave=${closeBalHover}
                >
                  <${AccountBalanceCard}
                    balance=${m.balance}
                    floating=${true}
                    pinned=${balPinned}
                    refreshing=${balanceRefreshing}
                    onRefresh=${onRefreshBalance}
                    onClose=${() => { setBalPinned(false); setBalHover(false); }}
                  />
                </div>
              `}
            </div>
            ${!m.isAdult && html`
              <div className="flex items-center gap-1.5">
                <${Icon} name="swap" className="muted" size=${14} /><span className="muted">Summer:</span>
                ${m.summer ? html`<${Pill} tone="blue">${m.summer}</${Pill}>` : html`<span className="muted">Confirm with senior teacher</span>`}
              </div>
            `}
            ${typeof onOpenPricing === "function" && html`
              <button
                type="button"
                onClick=${onOpenPricing}
                className="btn !h-7 !px-2.5 text-[11.5px] font-semibold flex items-center gap-1 text-blue-700 hover:bg-blue-50"
                title="Open pricing and installment plans in the left tab"
              >
                <${Icon} name="tag" size=${12} />
                <span>View Pricing & Installments</span>
              </button>
            `}
            <div className="ml-auto flex items-center gap-2">
              <span className="muted text-[11px] flex items-center gap-1">
                <${Icon} name="database" size=${12} />${source === "live" ? `Live SAP \u00B7 ${timeAgo(fetchedAt)}` : "SAP data"}
              </span>
              ${typeof onToggleBooking === "function" && html`
                <button
                  type="button"
                  onClick=${onToggleBooking}
                  className="btn btn-primary !h-8 !px-3 text-[12px] font-semibold flex items-center gap-1.5"
                  title="Open course schedules & registration"
                >
                  <${Icon} name="calendar" size=${14} />
                  <span>Schedules & Registration</span>
                </button>
              `}
            </div>
          </div>
        </div>
      `}
    </section>`;
  }

  function OverviewSkeleton() {
    return html`<section className="card px-4 py-3">
      <div className="flex items-center gap-4">
        <div className="skel w-11 h-11"></div>
        <div className="space-y-2"><div className="skel w-44 h-4"></div><div className="skel w-28 h-3"></div></div>
        <div className="flex-1 grid grid-cols-4 gap-4 pl-4">${[1, 2, 3, 4].map((i) => html`<div key=${i} className="space-y-2"><div className="skel w-16 h-3"></div><div className="skel w-24 h-4"></div></div>`)}</div>
      </div>
      <div className="mt-3 pt-3 border-t flex gap-6" style=${{ borderColor: "var(--line)" }}>${[1, 2, 3].map((i) => html`<div key=${i} className="skel w-48 h-5"></div>`)}</div>
    </section>`;
  }

  const { Toggle, PricingPanel, PricingScreen, PageTitle, MappingScreen, SettingsModal, RegistrationDetailsModal } = global.AppScreens;
  // Booking history
  // ==========================================================================
  function BookingHistory({ bookings, error, progression, rebookableInfo, seatCheckMap = {}, onCheckSeats, onBookAvailableSeat, onRebook, onInspectBooking, maxHeight = 400 }) {
    const counts = {
      all: bookings.length,
      courses: bookings.filter((b) => !isConsultation(b)).length,
      pt: bookings.filter(isConsultation).length
    };
    const defaultFilter = counts.courses > 0 ? "courses" : counts.pt > 0 ? "all" : "courses";
    const [filter, setFilter] = useState(defaultFilter);
    const [sort, setSort] = useState({ key: "start", dir: -1 });

    useEffect(() => {
      if (counts.courses === 0 && counts.pt > 0 && filter === "courses") {
        setFilter("all");
      }
    }, [bookings.length]);

    const rebookKeys = (rebookableInfo && rebookableInfo.rebookableKeys) || new Set();
    const rows = useMemo(() => {
      const rawFiltered = bookings
        .filter((b) => (filter === "all" ? true : filter === "courses" ? !isConsultation(b) : isConsultation(b)))
        .map((b, idx) => ({ ...b, ...bookingDates(b), _origIdx: idx }));

      const val = (r) => {
        if (sort.key === "start") {
          return KB.parseFlexibleDate(r.start)?.getTime() || parseBookingActionMs(r);
        }
        if (sort.key === "bookingDate") {
          return parseBookingActionMs(r);
        }
        return /date|start|end/i.test(sort.key)
          ? (KB.parseFlexibleDate(r[sort.key])?.getTime() || 0)
          : String(r[sort.key] || "");
      };

      return rawFiltered.sort((a, b) => {
        if (a.isNewlyBooked && !b.isNewlyBooked) return -1;
        if (!a.isNewlyBooked && b.isNewlyBooked) return 1;
        const vA = val(a);
        const vB = val(b);
        if (vA !== vB) return (vA > vB ? 1 : -1) * sort.dir;
        const actA = parseBookingActionMs(a);
        const actB = parseBookingActionMs(b);
        if (actA !== actB) return (actA > actB ? 1 : -1) * sort.dir;
        return sort.dir === -1 ? (a._origIdx - b._origIdx) : (b._origIdx - a._origIdx);
      });
    }, [bookings, filter, sort]);
    const th = (key, label) => html`<th onClick=${() => setSort((s) => ({ key, dir: s.key === key ? -s.dir : -1 }))}>
      <span className="inline-flex items-center gap-1">${label}<${Icon} name="sort" size=${11} className=${sort.key === key ? "text-blue-700" : "opacity-40"} /></span></th>`;

    return html`<div className="space-y-3">
      ${progression && progression.yearSummaries && progression.yearSummaries.length > 0 && html`
        <${CollapsibleSection}
          id="progression-summary"
          title=${progression.dualBandSummary
            ? `Academic Year & ${progression.dualBandSummary.band} 8-Term Progression (${progression.dualBandSummary.totalProjected}/8 Terms)`
            : `Academic Year & Term Progression (${progression.targetLevel})`}
          icon="cap"
          badge=${html`
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="pill pill-blue !text-[11px]">Academic Year: 1 Sep → End of Summer</span>
              ${progression.waitlistExcludedCount > 0 && html`
                <span className="pill pill-purple !text-[10.5px] font-semibold">Waitlist (${progression.waitlistExcludedCount}) Not Counted</span>
              `}
            </div>
          `}
          defaultOpen=${true}
        >
          ${progression.dualBandSummary && html`
            <div className="mb-2.5 p-2.5 rounded-[8px] border border-blue-200 bg-blue-50/50 flex items-center justify-between gap-3 flex-wrap text-[11.5px]">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-[#092b57]">
                  ${progression.dualBandSummary.band} → ${progression.dualBandSummary.nextBandLevel} Requirement: 8 Terms (4 in ${progression.dualBandSummary.part1.code} + 4 in ${progression.dualBandSummary.part2.code})
                </span>
                <span className="pill pill-blue !text-[10.5px] font-bold">
                  ${progression.dualBandSummary.part1.code}: ${progression.dualBandSummary.part1.countProjected}/4
                </span>
                <span className="pill pill-blue !text-[10.5px] font-bold">
                  ${progression.dualBandSummary.part2.code}: ${progression.dualBandSummary.part2.countProjected}/4
                </span>
                ${progression.dualBandSummary.summerMakeupProjected > 0 && html`
                  <span className="pill pill-green !text-[10.5px] font-bold">
                    Summer Makeup: +${progression.dualBandSummary.summerMakeupProjected}
                  </span>
                `}
              </div>
              ${progression.dualBandSummary.remainingTotal > 0 && html`
                <span className="text-teal-800 font-semibold">
                  ${progression.dualBandSummary.remainingTotal} term${progression.dualBandSummary.remainingTotal === 1 ? "" : "s"} remaining (can be made up in Summer Course)
                </span>
              `}
            </div>
          `}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[12px]">
            ${progression.yearSummaries.map((ys) => html`
              <div key=${ys.academicYear} className="p-2.5 rounded-[8px] border bg-slate-50/70 flex flex-col gap-1.5" style=${{ borderColor: "var(--line)" }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    Academic Year ${ys.academicYear}${ys.subLevelLabel ? ` (${ys.subLevelLabel})` : ""}
                  </span>
                  <span className="pill pill-gray !text-[10.5px]">${ys.bookedCount} Confirmed Term${ys.bookedCount === 1 ? "" : "s"}</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap text-[11.5px]">
                  <span className="muted">Winter:</span>
                  ${ys.winterTerms.length ? ys.winterTerms.map((t) => html`<span key=${t} className="pill pill-blue !text-[10.5px]">${t}</span>`) : html`<span className="muted">None</span>`}
                  <span className="muted ml-2">Summer:</span>
                  ${ys.summerTerms.length ? ys.summerTerms.map((t) => html`<span key=${t} className="pill pill-green !text-[10.5px]">${t}</span>`) : html`<span className="muted">None</span>`}
                </div>
                ${ys.note && html`<div className="text-[11px] text-amber-800 font-medium">${ys.note}</div>`}
              </div>
            `)}
          </div>
        </${CollapsibleSection}>
      `}

      <${CollapsibleSection}
        id="bookings-list"
        title="Bookings & Registrations"
        icon="calendar"
        badge=${html`<span className="pill pill-gray !text-[11px]">${rows.length} records</span>`}
        actions=${html`
          <div className="flex items-center gap-1">
            ${[["courses", "Courses"], ["pt", "Placement / Consultation"], ["all", "All"]].map(([k, l]) => html`
              <button key=${k} className=${`seg !py-0.5 !px-2 text-[11px] ${filter === k ? "active" : ""}`} onClick=${() => setFilter(k)}>
                ${l} <span className="muted">${counts[k]}</span>
              </button>
            `)}
          </div>
        `}
        defaultOpen=${true}
      >
        ${error && html`<div className="mb-2 pill pill-amber flex items-center gap-1" title=${error}><${Icon} name="alert" size=${12} /><span>History partially loaded: ${error}</span></div>`}
        ${rows.length === 0
          ? html`<div className="p-6 text-center muted flex flex-col items-center gap-1"><${Icon} name="inbox" size=${22} />No bookings in this view.</div>`
          : html`<div className="overflow-x-auto">
              <table className="tbl"><thead><tr>${th("courseDescription", "Course")}${th("bookingDate", "Booked on")}${th("start", "Start")}${th("end", "End")}${th("status", "Status")}${th("teachingCentre", "Teaching Centre")}<th className="text-right">Action</th></tr></thead>
              <tbody>${rows.map((r, i) => {
                const fmt12 = SAPC.formatClassTime12h || ((x) => x);
                const isCan = /(?:booking\s*)?cancel/i.test(r.status || "");
                const isWL = Boolean(isWaitlistBooking(r) && !isCan);
                const isCons = isConsultation(r);
                const rowRebookKey = SAPC.getBookingRebookKey ? SAPC.getBookingRebookKey(r) : "";
                const showRebookBtn = Boolean(isCan && !isCons && rowRebookKey && rebookKeys.has(rowRebookKey));
                const isNew = Boolean(r.isNewlyBooked || r._isNew);
                const seatState = seatCheckMap[rowRebookKey] || null;
                const seatRes = seatState && seatState.result;
                const seatLoading = Boolean(seatState && seatState.loading);
                const showSeatCheckBtn = Boolean(!isCons && onCheckSeats && isWL);
                const bookingTypeLabel = r.bookingType && r.bookingType !== "—" ? r.bookingType : "";
                return html`<tr key=${i}
                  onClick=${() => onInspectBooking && onInspectBooking(r)}
                  className="cursor-pointer hover:bg-blue-50/45 transition-colors"
                  title="Click row to open SAP Registration details (Begin, End, Canc.Date, Created/Changed, Fees)"
                  style=${isNew ? { backgroundColor: "rgba(16, 185, 129, 0.08)", borderLeft: "3.5px solid #10b981" } : isWL ? { backgroundColor: "rgba(147, 51, 234, 0.03)" } : null}>
                <td>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="font-medium">${fmt12(r.courseDescription || r.courseCode)}</div>
                    ${r.appointmentTimeSlot && html`<span className="pill pill-blue !text-[10.5px] !py-0 !px-1.5 font-mono font-bold" title="Scheduled appointment time slot in SAP">🕒 ${fmt12(r.appointmentTimeSlot)}</span>`}
                    ${isNew && html`<span className="pill pill-green !text-[10px] !py-0 !px-1.5 font-bold uppercase tracking-wide">Done · New</span>`}
                  </div>
                  <div className="muted text-[11px]">${r.courseCode}${r.className && r.className !== r.courseDescription ? ` · ${fmt12(r.className)}` : ""}</div>
                </td>
                <td className="num whitespace-nowrap">
                  <div>${r.bookingDate ? fmtDate(r.bookingDate) : "—"}</div>
                  ${r.bookingTime && html`<div className="text-[10px] muted font-mono">${r.bookingTime}</div>`}
                </td>
                <td className="num whitespace-nowrap font-medium">
                  <div>${r.start ? fmtDate(r.start) : "—"}</div>
                  ${r.appointmentTimeSlot && html`<div className="text-[10.5px] font-mono font-semibold text-blue-700">${fmt12(r.appointmentTimeSlot)}</div>`}
                  ${r.isAdjustedToClassDay && r.periodStart && r.periodStart !== r.start && html`
                    <span className="ml-1 text-[10px] text-blue-600 font-normal" title=${`Academic period: ${fmtDate(r.periodStart)} → ${fmtDate(r.periodEnd)} (aligned to class weekday)`}>•</span>
                  `}
                </td>
                <td className="num whitespace-nowrap">${r.end ? fmtDate(r.end) : "—"}</td>
                <td>
                  <div className="flex flex-col items-start gap-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      ${isWL ? html`
                        <${Pill} tone="purple" icon="clock">Waitlist</${Pill}>
                      ` : html`
                        <${Pill} tone=${bookingStatusTone(r.status, r.bookingType)}>${r.status || "—"}</${Pill}>
                      `}
                      ${isCons && /prebook|reserv/i.test(r.status || "") && !isCan && html`
                        <span className="pill pill-amber !text-[9.5px] !py-0 font-bold" title="Placement Test unpaid — payment required to attend">
                          Unpaid (200 EGP)
                        </span>
                      `}
                      ${isNew && html`<span className="text-[11px] font-bold text-emerald-700">✓ Done</span>`}
                    </div>
                    ${bookingTypeLabel && !isWL && !isCons && html`
                      <div className="text-[10.5px] text-slate-500 font-medium leading-tight pl-0.5">${bookingTypeLabel}</div>
                    `}
                    ${seatRes && html`
                      <div className="flex items-center gap-1 flex-wrap text-[10.5px]">
                        ${seatRes.available ? html`
                          <span className="pill pill-green !text-[10px] !py-0 font-bold">
                            ✓ ${seatRes.remainingSeats} seat${seatRes.remainingSeats === 1 ? "" : "s"} available${seatRes.maxCapacity ? ` (of ${seatRes.maxCapacity})` : ""}
                          </span>
                          ${onBookAvailableSeat && seatRes.matchedClass && html`
                            <button
                              type="button"
                              className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                              onClick=${(e) => { e.stopPropagation(); onBookAvailableSeat(seatRes.matchedClass); }}
                              title="Book this available slot now"
                            >
                              Book Now
                            </button>
                          `}
                        ` : seatRes.status === "full" ? html`
                          <span className="pill pill-red !text-[10px] !py-0 font-semibold">
                            Full (0 seats available)${seatRes.alternatives && seatRes.alternatives.length > 0 ? ` · ${seatRes.alternatives.length} alternative${seatRes.alternatives.length === 1 ? "" : "s"}` : ""}
                          </span>
                        ` : seatRes.status === "ended" ? html`
                          <span className="pill pill-gray !text-[10px] !py-0">Class Ended</span>
                        ` : html`
                          <span className="pill pill-gray !text-[10px] !py-0">Not Open for Booking</span>
                        `}
                      </div>
                    `}
                    ${seatState && seatState.error && html`
                      <span className="text-[10px] text-red-600">${seatState.error}</span>
                    `}
                  </div>
                </td>
                <td className="whitespace-nowrap">${(r.teachingCentre || "—").replace(/\s*Teaching Centre/i, "")}</td>
                <td className="text-right whitespace-nowrap">
                  <div className="flex items-center justify-end gap-1.5">
                    ${showSeatCheckBtn && html`
                      <button
                        type="button"
                        disabled=${seatLoading}
                        className=${`btn !h-6 !px-2 text-[11px] font-semibold flex items-center gap-1 ${isWL ? "!bg-purple-50 hover:!bg-purple-100 !text-purple-800 !border-purple-300" : "text-slate-600 hover:text-blue-700"}`}
                        onClick=${(e) => { e.stopPropagation(); onCheckSeats(r); }}
                        title="Check live seat availability in SAP for this class"
                      >
                        <${Icon} name=${seatLoading ? "refresh" : "users"} size=${11} className=${seatLoading ? "animate-spin" : ""} />
                        <span>${seatLoading ? "Checking…" : seatRes ? "Refresh Seats" : "Check Seats"}</span>
                      </button>
                    `}
                    ${showRebookBtn && html`
                      <button
                        type="button"
                        className="btn !h-6 !px-2 text-[11px] font-semibold !bg-amber-50 hover:!bg-amber-100 !text-amber-800 !border-amber-300 flex items-center gap-1 shadow-2xs"
                        onClick=${(e) => { e.stopPropagation(); onRebook && onRebook(r); }}
                        title="Re-book this exact cancelled slot in SAP"
                      >
                        <${Icon} name="zap" size=${11} className="text-amber-600" />
                        <span>Re-book</span>
                      </button>
                    `}
                    <button
                      type="button"
                      className="btn !h-6 !px-2 text-[11px] text-slate-600 hover:text-blue-700 flex items-center gap-1"
                      onClick=${(e) => { e.stopPropagation(); onInspectBooking && onInspectBooking(r); }}
                      title="View full SAP Registration details"
                    >
                      <${Icon} name="info" size=${12} />
                      <span>Details</span>
                    </button>
                  </div>
                </td>
              </tr>`;
              })}</tbody></table></div>`}
      </${CollapsibleSection}>
    </div>`;
  }

  function RecentBookings({ bookings, onViewAll }) {
    const recent = useMemo(() => {
      return bookings
        .filter((b) => !isConsultation(b))
        .map((b, idx) => ({ ...b, ...bookingDates(b), _origIdx: idx }))
        .sort((a, b) => {
          const sDiff = (KB.parseFlexibleDate(b.start)?.getTime() || 0) - (KB.parseFlexibleDate(a.start)?.getTime() || 0);
          if (sDiff !== 0) return sDiff;
          return (parseBookingActionMs(b) - parseBookingActionMs(a)) || (a._origIdx - b._origIdx);
        })
        .slice(0, 3);
    }, [bookings]);
    const fmt12 = SAPC.formatClassTime12h || ((x) => x);
    return html`<div className="card p-3 flex flex-col">
      <div className="flex items-center justify-between mb-2"><div className="font-semibold flex items-center gap-2"><${Icon} name="calendar" className="muted" />Recent bookings</div>
        <span className="muted text-[11.5px]">${bookings.length} total</span></div>
      <div className="flex-1 space-y-1.5">
        ${recent.length === 0 && html`<div className="muted text-[12px] py-3 text-center">No course bookings yet.</div>`}
        ${recent.map((b, i) => {
          const d = bookingDates(b);
          const isCan = /(?:booking\s*)?cancel/i.test(b.status || "");
          const isWL = Boolean(isWaitlistBooking(b) && !isCan);
          return html`<div key=${i} className="flex items-center justify-between gap-2 py-1.5 border-b last:border-0" style=${{ borderColor: "#f0f2f6" }}>
          <div className="min-w-0"><div className="font-medium truncate">${fmt12(b.courseDescription || b.courseCode)}</div><div className="muted text-[11px] truncate">${d.sessionName || fmtDate(b.bookingDate)}</div></div>
          ${isWL
            ? html`<${Pill} tone="purple" icon="clock">Waitlist</${Pill}>`
            : html`<${Pill} tone=${bookingStatusTone(b.status, b.bookingType)}>${b.status}</${Pill}>`}</div>`;
        })}
      </div>
      <button className="btn w-full justify-center mt-2" onClick=${onViewAll}>View full history<${Icon} name="chevRight" size=${14} /></button>
    </div>`;
  }

  function CancelledReservationsBanner({ cancelledInfo, onRebook }) {
    if (!cancelledInfo || cancelledInfo.count === 0) return null;
    const batch = cancelledInfo.latestBatch || [];
    const fmt12 = SAPC.formatClassTime12h || ((x) => x);
    const [selectedIdxSet, setSelectedIdxSet] = useState(() => new Set(batch.map((_, idx) => idx)));

    useEffect(() => {
      setSelectedIdxSet(new Set((cancelledInfo.latestBatch || []).map((_, idx) => idx)));
    }, [cancelledInfo.count, cancelledInfo.latestDate]);

    const toggleIdx = (idx) => {
      setSelectedIdxSet((prev) => {
        const next = new Set(prev);
        if (next.has(idx)) next.delete(idx);
        else next.add(idx);
        return next;
      });
    };

    const selectedItems = batch.filter((_, idx) => selectedIdxSet.has(idx));
    const isMultiple = batch.length > 1;

    return html`
      <div className="card p-3 border-amber-300 bg-amber-50/85 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-200/70 text-amber-800 grid place-items-center shrink-0 mt-0.5 font-bold">
            <${Icon} name="refresh" size=${16} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-amber-950 text-[13px]">
                ${isMultiple ? `24h Expired Reservation Batch (${batch.length} Terms)` : "24h Expired Reservation Detected"}
              </span>
              <span className="pill pill-red !text-[10px] font-bold">Auto-Cancelled (Unpaid 24h)</span>
              ${cancelledInfo.matchedAgentRecord && html`
                <span className="pill pill-blue !text-[10px] font-bold">Your Reservation</span>
              `}
              ${cancelledInfo.latestDate && html`
                <span className="text-amber-800 text-[11.5px] font-medium">Booked on: ${fmtDate(cancelledInfo.latestDate)}</span>
              `}
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[11.5px]">
              ${batch.map((b, idx) => {
                const dates = bookingDates(b);
                const branchName = b.teachingCentre ? b.teachingCentre.replace(/\s*Teaching Centre/i, "") : "";
                const checked = selectedIdxSet.has(idx);
                return html`
                  <label
                    key=${idx}
                    className=${`inline-flex items-center gap-1.5 border px-2.5 py-1 rounded-[6px] shadow-2xs cursor-pointer select-none transition-all ${
                      checked ? "bg-white border-amber-300 text-slate-900" : "bg-white/50 border-slate-200 text-slate-400 opacity-70"
                    }`}
                  >
                    ${isMultiple && html`
                      <input
                        type="checkbox"
                        className="accent-amber-600"
                        checked=${checked}
                        onChange=${() => toggleIdx(idx)}
                      />
                    `}
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-1 rounded">#${idx + 1}</span>
                    <b className="text-slate-800">${fmt12(b.className || b.courseDescription || b.courseCode)}</b>
                    ${branchName && html`<span className="text-slate-500 text-[11px]">(${branchName})</span>`}
                    ${dates.start && html`<span className="text-slate-400 text-[10.5px] num">${fmtDate(dates.start)} → ${fmtDate(dates.end)}</span>`}
                  </label>
                `;
              })}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
          <button
            type="button"
            disabled=${selectedItems.length === 0}
            className="btn btn-primary !h-8 !px-3 text-[12px] font-bold !bg-amber-600 hover:!bg-amber-700 !border-amber-600 text-white flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            onClick=${() => onRebook(selectedItems)}
          >
            <${Icon} name="zap" size=${13} />
            <span>
              ${selectedItems.length > 1
                ? `Re-book Selected (${selectedItems.length} Terms)`
                : "Re-book Slot in 1-Click"}
            </span>
          </button>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // Student Lookup screen
  // ==========================================================================
  function LookupScreen({ ctx }) {
    const { query, setQuery, runSearch, clear, loading, step, error, setError, results, current, pick, onPickRecent, recentStudents, model, pricing, rebookableInfo, seatCheckMap, onCheckSeats, onBookAvailableSeat, inputRef, cache, openSettings, bookingOpen, onToggleBooking, onRebookCancelled, onInspectBooking, onRefreshBalance, balanceRefreshing, setPage, studentTab, setStudentTab } = ctx;
    const tab = studentTab || "history";
    const setTab = setStudentTab || (() => {});
    useEffect(() => { setTab("history"); }, [current && current.profile && current.profile.studentId]);

    return html`<div className="flex flex-col gap-3 pb-6">
      <${SearchBar} value=${query} onChange=${setQuery} onSearch=${runSearch} onClear=${clear} loading=${loading} inputRef=${inputRef} />
      ${recentStudents && recentStudents.length >= 1 && html`
        <div className="flex items-center gap-1.5 flex-wrap text-[11px] px-1">
          <span className="muted font-semibold uppercase tracking-wider text-[10px]">Recent:</span>
          ${recentStudents.map((rs) => {
            const active = current && current.profile && String(current.profile.studentId).padStart(10, "0") === rs.studentNumber;
            const labelName = SAPC.formatStudentName(rs.fullName) || rs.fullName;
            return html`<button
              key=${rs.studentNumber}
              type="button"
              onClick=${() => (onPickRecent || pick)(rs)}
              className=${`px-2.5 py-1 rounded-full border text-[11.5px] transition-all inline-flex items-center ${
                active
                  ? "bg-blue-600 text-white border-blue-600 font-semibold shadow-sm"
                  : "bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-blue-700 hover:bg-blue-50/40"
              }`}
              title=${`Switch instantly to ${labelName} (ID ${rs.studentNumber})`}
            >
              <span className="truncate max-w-[160px]">${labelName}</span>
            </button>`;
          })}
        </div>
      `}

      ${loading && html`<div className="muted text-[12px] flex items-center gap-2"><${Icon} name="refresh" size=${13} className="animate-spin" />${step}</div>`}
      ${error && html`<${Banner} tone="red" icon=${error.code === "NO_COOKIE" || error.code === "EXPIRED" ? "wifiOff" : "alert"} title=${error.code === "EXPIRED" ? "SAP session expired." : error.code === "NO_COOKIE" ? "SAP not configured." : "Search failed."}
          action=${html`<div className="flex gap-1.5">${(error.code === "NO_COOKIE" || error.code === "EXPIRED") && html`<button className="btn !h-7" onClick=${openSettings}>Open Settings</button>`}<button className="btn btn-icon !h-7 !w-7" onClick=${() => setError(null)}><${Icon} name="x" size=${13} /></button></div>`}>${error.message}</${Banner}>`}
      ${results && results.length === 0 && !loading && html`<div className="card p-8 text-center flex flex-col items-center gap-1.5">
          <div className="w-11 h-11 rounded-xl grid place-items-center bg-slate-100 text-slate-500 mb-1"><${Icon} name="user" size=${22} /></div>
          <div className="font-semibold text-[14px]">No students found</div>
          <div className="muted text-[12.5px]">Nothing in SAP matches “${query}”. Check the number format, or try the email instead.</div></div>`}

      ${results && html`<${ResultsPicker} results=${results} selectedId=${current && current.profile.studentId} onPick=${pick} loading=${loading} cache=${cache} />`}

      ${loading && !current && html`<${OverviewSkeleton} />`}
      ${!results && !loading && !current && (recentStudents && recentStudents.length > 0 ? html`<div className="card p-4 max-w-[820px]">
          <div className="font-semibold text-[14px] mb-2" style=${{ color: "var(--bc-navy)" }}>Recent Students</div>
          <div className="divide-y" style=${{ borderColor: "var(--line)" }}>
            ${recentStudents.map((rs) => {
              const nm = SAPC.formatStudentName(rs.fullName) || rs.fullName;
              const ag = rs.dob ? KB.calculateDetailedAge(rs.dob) : null;
              return html`<button key=${rs.studentNumber} type="button" onClick=${() => (onPickRecent || pick)(rs)} className="w-full text-left flex items-center justify-between gap-3 py-2 px-1 hover:bg-slate-50 rounded-[7px]">
                <span className="font-medium text-[13.5px] truncate">${nm}</span>
                <span className="muted text-[12px] shrink-0">${[rs.teachingCentre, ag ? `${ag.years}y` : ""].filter(Boolean).join(" · ")}</span>
              </button>`;
            })}
          </div>
        </div>` : html`<div className="card p-6 max-w-[620px]">
          <div className="font-semibold text-[14px]" style=${{ color: "var(--bc-navy)" }}>Ready for Student Lookup</div>
          <div className="muted text-[13px] mt-1">Enter a Student ID, mobile number, or email above and press <kbd>Enter</kbd> to load the live SAP profile, balance, notes, and booking history.</div>
        </div>`)}

      ${current && model && html`
        <${StudentOverview}
          profile=${current.profile}
          m=${model}
          source=${current.source}
          fetchedAt=${current.fetchedAt}
          bookingOpen=${bookingOpen}
          onToggleBooking=${onToggleBooking}
          onOpenPricing=${() => setPage && setPage("pricing")}
          onRefreshBalance=${onRefreshBalance}
          balanceRefreshing=${balanceRefreshing}
        />
        ${rebookableInfo && rebookableInfo.count > 0 && html`
          <${CancelledReservationsBanner} cancelledInfo=${rebookableInfo} onRebook=${onRebookCancelled} />
        `}
        <div className="border-b flex" style=${{ borderColor: "var(--line)" }}>
          ${[
            ["history", `Booking History (${current.bookings.length})`, "calendar"],
            ["notes", "Student Notes", "note"],
            ["pricing", "Pricing & Enrollment", "tag"]
          ].map(([k, l, ic]) =>
            html`<button key=${k} className=${`tab ${tab === k ? "active" : ""}`} onClick=${() => setTab(k)}><${Icon} name=${ic} size=${14} />${l}</button>`)}
        </div>
        <div>
          ${tab === "history" && html`<${BookingHistory} bookings=${current.bookings} error=${current.historyError} progression=${model.progression} rebookableInfo=${rebookableInfo} seatCheckMap=${seatCheckMap} onCheckSeats=${onCheckSeats} onBookAvailableSeat=${onBookAvailableSeat} onRebook=${onRebookCancelled} onInspectBooking=${onInspectBooking} />`}
          ${tab === "notes" && html`<${NotesPanel} profile=${current.profile} progression=${model.progression} model=${model} onRefreshBalance=${onRefreshBalance} balanceRefreshing=${balanceRefreshing} />`}
          ${tab === "pricing" && html`<div className="grid grid-cols-1 xl:grid-cols-[260px_1fr] gap-3">
              <${RecentBookings} bookings=${current.bookings} onViewAll=${() => setTab("history")} />
              <${PricingPanel} p=${pricing} m=${model} />
            </div>`}
        </div>
      `}
    </div>`;
  }

  function NotesPanel({ profile, progression, model, onRefreshBalance, balanceRefreshing }) {
    const structuredNotes = profile.notesList || [];
    const notes = profile.notesAndHolds || [];
    const rawNotes = profile.rawNotesList || [];
    const allNotes = Array.from(new Set([...notes, ...rawNotes]));
    const detected = profile.detectedLevelFromNotes;
    const [noteQuery, setNoteQuery] = useState("");
    const [copiedNote, setCopiedNote] = useState(null);

    const copyText = async (label, text) => {
      if (!text) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
        }
        setCopiedNote(label);
        setTimeout(() => setCopiedNote(null), 1500);
      } catch (_) {}
    };

    const copyAllNotes = () => {
      const items = structuredNotes.length > 0
        ? structuredNotes.map((n) => `[${n.type || "Note"}] ${n.title || ""}\n${n.text ? n.text + "\n" : ""}Date: ${n.createdOn || "—"} | Advisor: ${n.createdBy || "—"}`)
        : allNotes;
      copyText("all", items.join("\n\n---\n\n"));
    };

    const filteredNotes = structuredNotes
      .map((n, idx) => ({ ...n, _origIdx: idx }))
      .filter((n) => {
        if (!noteQuery) return true;
        const q = noteQuery.toLowerCase();
        return `${n.type || ""} ${n.title || ""} ${n.text || ""} ${n.createdBy || ""}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const msA = KB.parseFlexibleDate(a.createdOn)?.getTime() || 0;
        const msB = KB.parseFlexibleDate(b.createdOn)?.getTime() || 0;
        if (msB !== msA) return msB - msA;
        return a._origIdx - b._origIdx;
      });

    return html`<div className="space-y-3">
      ${progression && progression.advisorNoteEn && html`
        <${CollapsibleSection}
          id="progression-note"
          title="Smart Advisor Note — Progression & Next Booking"
          icon=${progression.isUpgradeReadyNow ? "sparkle" : "info"}
          badge=${progression.recommendedBookingLevel || progression.recommendedLevelToBook ? html`
            <span className="pill pill-green !text-[11px] font-bold">
              Book: ${progression.recommendedBookingLevel || progression.recommendedLevelToBook}${progression.recommendedTermToBook ? ` (${progression.recommendedTermToBook})` : ""}
            </span>
          ` : null}
          actions=${html`
            <button type="button" className="btn !h-6 !px-2 text-[11px] flex items-center gap-1"
              onClick=${() => copyText("advisor", progression.advisorNoteEn)}
              title="Copy advisor progression note">
              <${Icon} name=${copiedNote === "advisor" ? "check" : "copy"} size=${12} />
              <span>${copiedNote === "advisor" ? "Copied \u2713" : "Copy Note"}</span>
            </button>
          `}
          defaultOpen=${true}
        >
          <div className="space-y-2 text-[12.5px]">
            <div className="text-slate-800 leading-relaxed p-2.5 rounded-[8px] bg-slate-50 border border-slate-200 select-text">
              <b>Advisor note:</b> ${progression.advisorNoteEn}
            </div>
          </div>
        </${CollapsibleSection}>
      `}

      ${model && model.hasPrebookedPT ? html`
        <div className="rounded-[10px] p-3 flex items-center justify-between text-[12.5px] border bg-amber-50/90 border-amber-300 text-amber-950">
          <div className="flex items-center gap-2">
            <${Icon} name="alert" size=${17} className="text-amber-600 shrink-0" />
            <span>
              <b>Placement test prebooked (${(model.prebookedPT && (model.prebookedPT.courseDescription || model.prebookedPT.className)) || "Online/Phone Consultation"}):</b>
              {" "}Placement Test is prebooked and awaiting payment (200 EGP) — level will be assigned after payment and test completion.
            </span>
          </div>
          <span className="pill pill-amber shrink-0 font-bold">Unpaid · Awaiting Payment (200 EGP)</span>
        </div>
      ` : (!profile.isEarlyYears && !(model && model.isEarlyYears) && !profile.hasPrebookedPT && !(model && model.hasPrebookedPT) && (profile.isNoLevel || (!/no\s*level\s*assigned/i.test(detected || "") && /no level|راسب|ساقط/i.test(detected || "")))) ? html`
        <div className="rounded-[10px] p-3 flex items-center justify-between text-[12.5px] border" style=${{ background: "var(--red-50)", borderColor: "#fecaca", color: "#991b1b" }}>
          <div className="flex items-center gap-2">
            <${Icon} name="alert" size=${17} className="text-red-600 shrink-0" />
            <span><b>Placement test result — No Level (did not pass):</b> student did not achieve the required score. Direct booking is blocked; placement test rebooking is required (200 EGP).</span>
          </div>
          <span className="pill pill-red shrink-0">Retest required</span>
        </div>
      ` : (model && model.analysis && model.analysis.hasCompletedPTWithoutLevel && !detected) ? html`
        <div className="rounded-[10px] p-3 flex items-center justify-between text-[12.5px] border bg-amber-50/90 border-amber-300 text-amber-950">
          <div className="flex items-center gap-2">
            <${Icon} name="alert" size=${17} className="text-amber-600 shrink-0" />
            <span>
              <b>Consultation Completed — No Level Recorded in SAP:</b>{" "}
              Consultation is marked Completed with Success in SAP, but no level is recorded in Notes or Recommended Academic Level.
            </span>
          </div>
          <span className="pill pill-amber shrink-0 font-bold">No Level Recorded</span>
        </div>
      ` : (detected && !/^A0$|\(A0\)/i.test(detected)) && html`
        <div className="rounded-[10px] p-3 flex items-center justify-between text-[12.5px] border" style=${{ background: "var(--green-50)", borderColor: "#bbf7d0", color: "var(--green)" }}>
          <div className="flex items-center gap-2">
            <${Icon} name="check" size=${16} />
            <span>
              <b>Level extracted from SAP Notes${profile.detectedLevelDate ? ` (${fmtDate(profile.detectedLevelDate)})` : ""}:</b>{" "}
              <span className="font-bold underline">${detected}</span> applied to student profile.
            </span>
          </div>
          <span className="pill pill-green font-semibold">${detected}</span>
        </div>
      `}

      <div className="grid grid-cols-[1.5fr_1fr] gap-3">
        <${CollapsibleSection}
          id="notes-advising"
          title="SAP Student Notes & Advising"
          icon="note"
          badge=${html`<span className="pill pill-gray !text-[11px]">${structuredNotes.length || allNotes.length} entries</span>`}
          actions=${html`
            <div className="flex items-center gap-2">
              ${structuredNotes.length > 2 && html`
                <input
                  type="text"
                  placeholder="Filter notes..."
                  value=${noteQuery}
                  onChange=${(e) => setNoteQuery(e.target.value)}
                  className="input !h-6 !px-2 text-[11px] w-28"
                  onClick=${(e) => e.stopPropagation()}
                />
              `}
              <button type="button" className="btn !h-6 !px-2 text-[11px] flex items-center gap-1" onClick=${copyAllNotes} title="Copy all notes">
                <${Icon} name=${copiedNote === "all" ? "check" : "copy"} size=${12} />
                <span>${copiedNote === "all" ? "Copied \u2713" : "Copy All"}</span>
              </button>
            </div>
          `}
          defaultOpen=${true}
        >
          ${structuredNotes.length > 0 ? html`
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th style=${{ width: 110 }}>Type</th>
                    <th>Title & Content</th>
                    <th style=${{ width: 110 }}>Created On</th>
                    <th style=${{ width: 90 }}>Advisor</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredNotes.map((n, i) => {
                    const isNoLvl = !(model && (model.isEarlyYears || model.hasPrebookedPT)) && Boolean(n.isNoLevel || (!/no\s*level\s*assigned/i.test(n.title || n.text || "") && /no\s*level|راسب|ساقط|fail/i.test(n.title || n.text || "")));
                    const hasLvl = !isNoLvl && Boolean(n.detectedLevel || /BEG|A0|Beginner/i.test(n.title || n.text || ""));
                    const isHold = !isNoLvl && /hold|alert|warning/i.test(n.type || n.title || "");
                    const isAr = /[\u0600-\u06FF]/.test(n.title || n.text || "");
                    return html`<tr key=${i} style=${isNoLvl ? { background: "var(--red-50)" } : hasLvl ? { background: "var(--green-50)" } : null}>
                      <td>
                        <span className=${`pill ${isNoLvl ? "pill-red" : hasLvl ? "pill-green" : isHold ? "pill-amber" : "pill-gray"} !text-[10px]`}>
                          ${isNoLvl ? "No Level (Failed PT)" : n.detectedLevel ? `Level: ${n.detectedLevel}` : (n.type || "Note")}
                        </span>
                      </td>
                      <td>
                        <div className="flex items-start justify-between gap-1.5">
                          <div className=${`font-medium text-[12px] ${isNoLvl ? "text-red-800 font-bold" : hasLvl ? "text-green-800 font-bold" : "text-slate-800"}`} dir=${isAr ? "rtl" : "ltr"}>
                            ${isNoLvl && html`<${Icon} name="alert" size=${13} className="text-red-600 inline mr-1" />`}
                            ${n.title || n.text}
                          </div>
                          <button type="button" className="muted hover:text-blue-700 p-0.5 shrink-0" onClick=${() => copyText(i, `${n.title || ""}\n${n.text || ""}`)} title="Copy note">
                            <${Icon} name=${copiedNote === i ? "check" : "copy"} size=${12} />
                          </button>
                        </div>
                        ${n.text && n.text !== n.title && html`
                          <div className="text-[11.5px] muted whitespace-pre-wrap mt-1 leading-relaxed" dir=${isAr ? "rtl" : "ltr"}>
                            ${n.text}
                          </div>
                        `}
                      </td>
                      <td className="num whitespace-nowrap text-[11.5px]">${n.createdOn ? fmtDate(n.createdOn) : "—"}</td>
                      <td className="text-[11.5px] font-mono">${n.createdBy || "—"}</td>
                    </tr>`;
                  })}
                </tbody>
              </table>
            </div>
          ` : allNotes.length ? html`
            <div className="space-y-1.5">
              ${allNotes.map((n, i) => html`<div key=${i} className="py-2 border-b last:border-0 flex items-start justify-between gap-2 text-[12px]" style=${{ borderColor: "#f0f2f6" }}>
                <div className="flex items-start gap-2">
                  <${Icon} name=${/active hold/i.test(n) ? "alert" : "note"} size=${14} className=${/active hold/i.test(n) ? "text-red-700 mt-0.5" : "muted mt-0.5"} />
                  <span className="leading-relaxed select-text font-medium">${n}</span>
                </div>
                <button type="button" className="muted hover:text-blue-700 p-0.5 shrink-0" onClick=${() => copyText(i, n)} title="Copy">
                  <${Icon} name=${copiedNote === i ? "check" : "copy"} size=${12} />
                </button>
              </div>`)}
            </div>
          ` : html`<div className="muted text-[12px] py-6 text-center">No notes or holds recorded on this SAP profile.</div>`}
        </${CollapsibleSection}>

        <${CollapsibleSection}
          id="notes-contact"
          title="Contact & Account Info"
          icon="user"
          defaultOpen=${true}
        >
          <div className="space-y-1">
            ${[
              ["phone", "Mobile", [profile.phonePrefix, profile.phone].filter(Boolean).join(" ")],
              ["mail", "Email", profile.email],
              ["user", "Language", profile.language],
              ["pin", "Country", profile.country],
              ["building", "Centre", profile.teachingCentre],
              ["clipboard", "Student ID", profile.studentId],
            ].map(([ic, l, v]) => html`
              <div key=${l} className="flex items-center justify-between gap-2 py-1.5 text-[12px] border-b last:border-0" style=${{ borderColor: "#f0f2f6" }}>
                <div className="flex items-center gap-2 min-w-0">
                  <${Icon} name=${ic} size=${13} className="muted shrink-0" />
                  <span className="muted w-20 shrink-0">${l}</span>
                  <span className="truncate font-medium">${v || "—"}</span>
                </div>
                ${v && html`
                  <button type="button" className="muted hover:text-blue-700 p-0.5 shrink-0" onClick=${() => copyText(l, v)} title=${`Copy ${l}`}>
                    <${Icon} name=${copiedNote === l ? "check" : "copy"} size=${12} />
                  </button>
                `}
              </div>
            `)}
          </div>
          <div className="mt-3 p-2 rounded-[6px] bg-slate-50 text-[11px] muted flex items-center gap-1.5">
            <${Icon} name="info" size=${13} />
            <span>Profile and notes synced live from SAP.</span>
          </div>
        </${CollapsibleSection}>
      </div>

      ${profile.recLevels && profile.recLevels.length > 0 && html`
        <${CollapsibleSection}
          id="notes-reclevels"
          title="Recommended Academic Level History (SAP)"
          icon="cap"
          badge=${html`<span className="pill pill-green !text-[11px] font-bold">Latest: ${profile.latestRecLevel || profile.level}</span>`}
          defaultOpen=${true}
        >
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Academic Level</th>
                  <th>Booking Origin</th>
                  <th>Reference</th>
                  <th>Valid Until</th>
                  <th>Advisor</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                ${profile.recLevels.map((r, i) => {
                  const isLatest = r.level === (profile.latestRecLevel || profile.level);
                  return html`<tr key=${i} style=${isLatest ? { background: "var(--green-50)" } : null}>
                    <td>
                      <span className=${`pill ${isLatest ? "pill-green font-bold" : "pill-blue"} !text-[11px]`}>
                        ${r.level} ${isLatest ? "(Current)" : ""}
                      </span>
                    </td>
                    <td className="text-[12px]">${r.origin || "—"}</td>
                    <td className="text-[12px] font-medium">${r.reference || "—"}</td>
                    <td className="num text-[11.5px] whitespace-nowrap">${r.validUntil ? fmtDate(r.validUntil) : "—"}</td>
                    <td className="text-[11.5px] font-mono">${r.changedBy || "—"}</td>
                    <td className="num text-[11.5px] whitespace-nowrap">${r.changedOn ? fmtDate(r.changedOn) : r.timestamp ? fmtDate(r.timestamp.split(" ")[0]) : "—"}</td>
                  </tr>`;
                })}
              </tbody>
            </table>
          </div>
        </${CollapsibleSection}>
      `}

      ${profile.accountBalance && html`
        <${CollapsibleSection}
          id="notes-balance"
          title="Account Balance & Payment History (FPL9)"
          icon="card"
          badge=${html`<span className=${`pill ${profile.accountBalance.loading ? "pill-gray" : profile.accountBalance.isCredit ? "pill-blue" : profile.accountBalance.isDebt ? "pill-red" : "pill-green"} !text-[11px] font-bold`}>
            ${profile.accountBalance.loading
              ? "Checking FPL9…"
              : profile.accountBalance.isCredit
                ? `Credit: ${profile.accountBalance.formatted}`
                : profile.accountBalance.isDebt
                  ? `Amount due: ${profile.accountBalance.formatted}`
                  : "Fully settled (0 EGP)"}
          </span>`}
          defaultOpen=${true}
        >
          <${AccountBalanceCard}
            balance=${profile.accountBalance}
            floating=${false}
            pinned=${false}
            refreshing=${balanceRefreshing}
            onRefresh=${onRefreshBalance}
          />
        </${CollapsibleSection}>
      `}
    </div>`;
  }

  // ==========================================================================
  // App
  // ==========================================================================
  const STUDENT_CACHE_KEY = "sap_hub_student_cache_v1";
  const RECENT_STUDENTS_KEY = "sap_hub_recent_students_v1";
  const STUDENT_CACHE_MAX_AGE_MS = 30 * 60 * 1000;
  const STUDENT_CACHE_FRESH_MS = 3 * 60 * 1000;
  const STUDENT_CACHE_LIMIT = 20;

  function loadSessionJson(key, fallback) {
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveSessionJson(key, val) {
    try {
      sessionStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }

  function loadLocalJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveLocalJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }

  function loadInitialStudentCache() {
    const raw = loadSessionJson(STUDENT_CACHE_KEY, {});
    const now = Date.now();
    const cleaned = {};
    for (const [k, v] of Object.entries(raw || {})) {
      if (!v || v.isPartial || !v.profile) continue;
      const ts = v.fetchedAt ? new Date(v.fetchedAt).getTime() : 0;
      if (ts && now - ts < STUDENT_CACHE_MAX_AGE_MS) {
        cleaned[k] = v;
      }
    }
    return cleaned;
  }

  function App() {
    const [page, setPage] = useState("lookup");
    const [settings, setSettings] = useState(() => location.hash.includes("settings"));
    const [conn, setConn] = useState({ state: "idle" });
    const [refreshing, setRefreshing] = useState(false);
    const [query, setQuery] = useState(() => decodeURIComponent((location.hash.match(/q=([^&]+)/) || [])[1] || ""));
    const [loading, setLoading] = useState(false);
    const [step, setStep] = useState("");
    const [error, setError] = useState(null);
    const [results, setResults] = useState(null);
    const [current, setCurrent] = useState(null); // { profile, bookings, source, fetchedAt, historyError }
    const [cache, setCache] = useState(() => loadInitialStudentCache());
    const [recentStudents, setRecentStudents] = useState(() => {
      const arr = loadLocalJson(RECENT_STUDENTS_KEY, []);
      return Array.isArray(arr) ? arr.slice(0, 8) : [];
    });
    const [familyGroups, setFamilyGroups] = useState({});
    const [studentFamilyMap, setStudentFamilyMap] = useState({});
    const [syncStatus, setSyncStatus] = useState(null);
    const [bookingWorkspaces, setBookingWorkspaces] = useState({});
    const [bookingInitialClasses, setBookingInitialClasses] = useState(null);
    const [studentTab, setStudentTab] = useState("history");
    const [selectedBookingDetail, setSelectedBookingDetail] = useState(null);
    const [regDetailsCache, setRegDetailsCache] = useState({});
    const [seatCheckMap, setSeatCheckMap] = useState({});
    const [balanceRefreshing, setBalanceRefreshing] = useState(false);
    const [toast, setToast] = useState(null);
    const inputRef = useRef(null);
    const searchSeqRef = useRef(0);
    const recentStudentsRef = useRef(recentStudents);
    const familyGroupsRef = useRef({});
    const studentFamilyMapRef = useRef({});
    const resultsRef = useRef(null);

    // Auto-dismiss toast after 7s
    useEffect(() => {
      if (!toast) return;
      const t = setTimeout(() => setToast(null), 7000);
      return () => clearTimeout(t);
    }, [toast]);

    // Persist non-partial student cache (capped to 20 most recent) & recent students list
    useEffect(() => {
      const entries = Object.entries(cache || {}).filter(([, v]) => v && !v.isPartial && v.profile);
      entries.sort((a, b) => {
        const ta = a[1].fetchedAt ? new Date(a[1].fetchedAt).getTime() : 0;
        const tb = b[1].fetchedAt ? new Date(b[1].fetchedAt).getTime() : 0;
        return tb - ta;
      });
      const trimmed = {};
      for (const [k, v] of entries.slice(0, STUDENT_CACHE_LIMIT)) {
        trimmed[k] = v;
      }
      saveSessionJson(STUDENT_CACHE_KEY, trimmed);
    }, [cache]);

    useEffect(() => {
      if (Array.isArray(recentStudents)) {
        saveLocalJson(RECENT_STUDENTS_KEY, recentStudents.slice(0, 8));
      }
    }, [recentStudents]);

    useEffect(() => {
      async function checkSync() {
        if (typeof document !== "undefined" && document.hidden) return;
        try {
          const res = await Svc.fetchServerSyncedCookie();
          if (res) {
            setSyncStatus(res);
            if (res.hasSessionId) {
              setConn({ state: "connected", at: new Date() });
              if (!location.hash.includes("settings")) {
                setSettings(false);
              }
              if (!query && Svc.prewarm) {
                Svc.prewarm().catch(() => {});
              }
            }
          }
        } catch (e) {}
      }
      function onVisChange() {
        if (!document.hidden) checkSync();
      }
      if (!query && Svc.hasCookie() && Svc.prewarm) {
        Svc.prewarm().catch(() => {});
      }
      checkSync();
      const interval = setInterval(checkSync, 25000);
      document.addEventListener("visibilitychange", onVisChange);
      return () => {
        clearInterval(interval);
        document.removeEventListener("visibilitychange", onVisChange);
      };
    }, []);

    const model = useMemo(() => (current ? deriveStudent(current.profile, current.bookings, results) : null), [current, results]);
    const pricing = usePricing(current ? current.profile.dob : "", model);

    useEffect(() => {
      const onKey = (e) => {
        if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
          e.preventDefault(); setPage("lookup"); setTimeout(() => inputRef.current && inputRef.current.focus(), 0);
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, []);

    const fail = (e) => {
      setError({ message: e.message, code: e.code });
      setConn({ state: "error", message: e.message });
    };

    function makeInitialRecord(row) {
      const sId = String(row.studentNumber || row.studentId || "").padStart(10, "0");
      const fullName = SAPC.formatStudentName(row.fullName || `${row.firstName || ""} ${row.lastName || ""}`);
      const firstName = SAPC.formatStudentName(row.firstName || "");
      const lastName = SAPC.formatStudentName(row.lastName || "");
      return {
        profile: {
          studentId: sId,
          fullName: fullName || "Student",
          firstName: firstName,
          lastName: lastName,
          dob: row.dob || "",
          phone: row.phone || "",
          email: row.email || "",
          teachingCentre: row.teachingCentre || "",
          country: row.country || "Egypt",
          level: row.level || "Checking level…",
          outsideLevel: row.level || "",
          levelSource: "SAP Search",
          notesList: [],
          rawNotesList: [],
          recLevels: [],
          accountBalance: row.accountBalance || { open: 0, isSettled: true, amount: 0, formatted: "0 EGP" },
          isPartial: true,
        },
        bookings: [],
        source: "live",
        fetchedAt: new Date(),
        isPartial: true,
      };
    }

    const activeStudentId = current && current.profile
      ? String(current.profile.studentId || current.profile.studentNumber || "").padStart(10, "0")
      : "";
    const activeWorkspace = activeStudentId ? (bookingWorkspaces[activeStudentId] || null) : null;
    const bookingOpen = Boolean(activeWorkspace && activeWorkspace.isOpen);

    function updateBookingWorkspace(sId, patchOrFn) {
      const cleanId = String(sId || activeStudentId || "").padStart(10, "0");
      if (!cleanId || cleanId === "0000000000") return;
      setBookingWorkspaces((prev) => {
        const cur = prev[cleanId] || {};
        const patch = typeof patchOrFn === "function" ? patchOrFn(cur) : patchOrFn;
        return { ...prev, [cleanId]: { ...cur, ...patch, updatedAt: Date.now() } };
      });
    }

    function openBookingForStudent(sId, extraPatch = {}) {
      const cleanId = String(sId || activeStudentId || "").padStart(10, "0");
      if (!cleanId || cleanId === "0000000000") return;
      updateBookingWorkspace(cleanId, { isOpen: true, ...extraPatch });
    }

    function closeBookingForStudent(sId) {
      const cleanId = String(sId || activeStudentId || "").padStart(10, "0");
      if (!cleanId || cleanId === "0000000000") return;
      updateBookingWorkspace(cleanId, { isOpen: false });
    }

    const siblingResolution = useMemo(() => {
      if (SAPC.resolveSiblingGroupMembers) {
        return SAPC.resolveSiblingGroupMembers({
          activeStudentId,
          currentResults: results,
          familyGroups,
          studentFamilyMap,
          cache,
          recentStudents,
        });
      }
      return { members: [], siblingIds: new Set(), isDuplicateSameStudent: false };
    }, [activeStudentId, results, familyGroups, studentFamilyMap, cache, recentStudents]);

    const otherChildrenWorkspaces = useMemo(() => {
      if (!siblingResolution || !siblingResolution.siblingIds || siblingResolution.siblingIds.size === 0) return [];
      return Object.entries(bookingWorkspaces)
        .filter(([wsId, ws]) => wsId !== activeStudentId && siblingResolution.siblingIds.has(wsId) && ws && Array.isArray(ws.classesList) && ws.classesList.length > 0)
        .map(([wsId, ws]) => {
          const cachedRec = cache[wsId];
          const prof = cachedRec && cachedRec.profile;
          const derivedM = prof ? deriveStudent(prof, cachedRec.bookings, results) : null;
          const fullName = SAPC.formatStudentName((prof && prof.fullName) || ws.studentName || wsId);
          const firstName = SAPC.formatStudentName((prof && prof.firstName) || fullName.split(/\s+/)[0] || wsId);
          return {
            studentId: wsId,
            fullName,
            firstName,
            level: (derivedM && (derivedM.recommendedBookingLevel || derivedM.level)) || ws.level || "",
            classesList: ws.classesList,
          };
        });
    }, [bookingWorkspaces, activeStudentId, siblingResolution, cache, results]);

    const familyChildrenList = useMemo(() => {
      if (!siblingResolution || siblingResolution.isDuplicateSameStudent || !Array.isArray(siblingResolution.members) || siblingResolution.members.length <= 1) {
        return [];
      }
      return siblingResolution.members.map((m) => {
        const sid = m.studentId;
        const cRec = cache[sid];
        const ws = bookingWorkspaces[sid];
        const prof = cRec && cRec.profile;
        const derivedM = prof ? deriveStudent(prof, cRec.bookings, results) : null;
        return {
          ...m,
          level: (derivedM && (derivedM.recommendedBookingLevel || derivedM.level)) || (ws && ws.level) || "",
          loadedCount: ws && Array.isArray(ws.classesList) ? ws.classesList.length : 0,
          hasOpenWindow: Boolean(ws && ws.isOpen),
        };
      });
    }, [siblingResolution, cache, bookingWorkspaces, results]);

    function recordRecentAndPrune(entry, activeFamilyList) {
      if (!entry || !entry.studentNumber) return;
      const activeGroupIds = (Array.isArray(activeFamilyList) ? activeFamilyList : [entry])
        .map((r) => String((r && (r.studentNumber || r.studentId)) || "").padStart(10, "0"))
        .filter((id) => id && id !== "0000000000");
      const nextRecent = SAPC.updateRecentStudentsList
        ? SAPC.updateRecentStudentsList(recentStudentsRef.current, entry, { maxCount: 5, activeGroupIds })
        : [entry, ...recentStudentsRef.current.filter((x) => x.studentNumber !== entry.studentNumber)].slice(0, 5);
      recentStudentsRef.current = nextRecent;
      setRecentStudents(nextRecent);

      const retainedIds = new Set(nextRecent.map((x) => x.studentNumber));
      activeGroupIds.forEach((id) => retainedIds.add(id));

      setBookingWorkspaces((prev) => {
        let changed = false;
        const next = {};
        Object.keys(prev).forEach((k) => {
          if (retainedIds.has(k)) next[k] = prev[k];
          else changed = true;
        });
        return changed ? next : prev;
      });
      setCache((prev) => {
        let changed = false;
        const next = {};
        Object.keys(prev).forEach((k) => {
          if (retainedIds.has(k)) next[k] = prev[k];
          else changed = true;
        });
        return changed ? next : prev;
      });
      setRegDetailsCache((prev) => {
        let changed = false;
        const next = {};
        Object.keys(prev).forEach((k) => {
          const sid = k.split("|")[0];
          if (retainedIds.has(sid)) next[k] = prev[k];
          else changed = true;
        });
        return changed ? next : prev;
      });
      setSeatCheckMap((prev) => {
        let changed = false;
        const next = {};
        Object.keys(prev).forEach((k) => {
          const item = prev[k];
          if (!item || !item.studentId || retainedIds.has(item.studentId)) next[k] = item;
          else changed = true;
        });
        return changed ? next : prev;
      });
      if (Svc.pruneBalanceCache) Svc.pruneBalanceCache(retainedIds);

      const curGroups = familyGroupsRef.current || {};
      const nextGroups = {};
      let grpChanged = false;
      Object.keys(curGroups).forEach((gid) => {
        const members = curGroups[gid];
        const anyRetained = Array.isArray(members) && members.some((m) => retainedIds.has(String(m.studentNumber || m.studentId || "").padStart(10, "0")));
        if (anyRetained) nextGroups[gid] = members;
        else grpChanged = true;
      });
      if (grpChanged) {
        familyGroupsRef.current = nextGroups;
        setFamilyGroups(nextGroups);
      }

      const curMap = studentFamilyMapRef.current || {};
      const nextMap = {};
      let mapChanged = false;
      Object.keys(curMap).forEach((sid) => {
        if (retainedIds.has(sid) && nextGroups[curMap[sid]]) nextMap[sid] = curMap[sid];
        else mapChanged = true;
      });
      if (mapChanged) {
        studentFamilyMapRef.current = nextMap;
        setStudentFamilyMap(nextMap);
      }
    }

    async function openRow(row, seq = searchSeqRef.current, forceReload = false, opts = {}) {
      const sId = String(row.studentNumber || row.studentId || "").padStart(10, "0");
      if (Svc.getActiveRegStudentId && Svc.getActiveRegStudentId() && Svc.getActiveRegStudentId() !== sId && Svc.releaseRegistrationSession) {
        Svc.releaseRegistrationSession().catch(() => {});
      }

      const fgId = opts.familyGroupId || row.familyGroupId || studentFamilyMapRef.current[sId] || "";
      let activeFamilyList = opts.activeFamilyList;
      if (!Array.isArray(activeFamilyList) || activeFamilyList.length === 0) {
        if (fgId && Array.isArray(familyGroupsRef.current[fgId])) {
          activeFamilyList = familyGroupsRef.current[fgId];
        } else if (Array.isArray(resultsRef.current) && resultsRef.current.some((r) => String(r.studentNumber || r.studentId || "").padStart(10, "0") === sId)) {
          activeFamilyList = resultsRef.current;
        } else {
          activeFamilyList = [{ ...row, studentNumber: sId, studentId: sId, familyGroupId: fgId }];
        }
      }

      const makeRecentEntry = (prof) => ({
        studentNumber: sId,
        studentId: sId,
        fullName: SAPC.formatStudentName((prof && prof.fullName) || row.fullName || `${row.firstName || ""} ${row.lastName || ""}` || sId) || sId,
        dob: (prof && prof.dob) || row.dob || "",
        teachingCentre: (prof && prof.teachingCentre) || row.teachingCentre || "",
        familyGroupId: fgId,
      });

      // Instant 0ms render from memory/sessionStorage cache (Stale-While-Revalidate!)
      const cachedRec = cache[sId];
      if (!forceReload && cachedRec && !cachedRec.isPartial) {
        setCurrent(cachedRec);
        recordRecentAndPrune(makeRecentEntry(cachedRec.profile), activeFamilyList);
        const ageMs = Date.now() - (cachedRec.fetchedAt ? new Date(cachedRec.fetchedAt).getTime() : 0);
        if (ageMs >= 0 && ageMs < STUDENT_CACHE_FRESH_MS) {
          return;
        }
        // Stale (3-30m): refresh silently in background without blocking spinner
        Svc.openStudent(
          row,
          null,
          (partial) => {
            if (seq !== searchSeqRef.current) return;
            const liveRec = { ...partial, source: "live", fetchedAt: new Date() };
            setCache((prev) => ({ ...prev, [sId]: liveRec }));
            setCurrent((curr) => (curr && curr.profile && String(curr.profile.studentId).padStart(10, "0") === sId ? liveRec : curr));
          }
        ).then((r) => {
          if (seq !== searchSeqRef.current || !r) return;
          const finalRec = { ...r, source: "live", isPartial: false };
          setCache((prev) => ({ ...prev, [sId]: finalRec }));
          setCurrent((curr) => (curr && curr.profile && String(curr.profile.studentId).padStart(10, "0") === sId ? finalRec : curr));
        }).catch(() => {});
        return;
      }

      // 1. Immediately show initial student card from row info so user sees it right away!
      const initialRec = cachedRec || makeInitialRecord(row);
      setCurrent(initialRec);
      recordRecentAndPrune(makeRecentEntry(initialRec.profile), activeFamilyList);
      setLoading(true);

      try {
        const r = await Svc.openStudent(
          row,
          (msg) => {
            if (seq === searchSeqRef.current) setStep(msg);
          },
          (partial) => {
            if (seq !== searchSeqRef.current) return;
            const liveRec = { ...partial, source: "live", fetchedAt: new Date() };
            setCache((prev) => ({ ...prev, [sId]: liveRec }));
            setCurrent((curr) => {
              if (!curr || !curr.profile || String(curr.profile.studentId).padStart(10, "0") === sId) {
                return liveRec;
              }
              return curr;
            });
          }
        );
        if (seq !== searchSeqRef.current) return;
        const finalRec = { ...r, source: "live", isPartial: false };
        setCache((prev) => ({ ...prev, [sId]: finalRec }));
        recordRecentAndPrune(makeRecentEntry(finalRec.profile), activeFamilyList);
        setCurrent((curr) => {
          if (!curr || !curr.profile || String(curr.profile.studentId).padStart(10, "0") === sId) {
            return finalRec;
          }
          return curr;
        });
        setConn({ state: "connected", at: new Date() });

        // Automatically hydrate exact Consultation / Placement Test date & time slot (e.g. 02.12.2026 · 14:30 - 15:00)
        // in the background when a student has an active/prebooked Consultation (or consultation-only history) without hydrated slot details!
        const hasAnyCourseBookings = (finalRec.bookings || []).some((b) => !isConsultation(b));
        const unhydratedConsult = (finalRec.bookings || []).find((b) => {
          if (!isConsultation(b)) return false;
          const st = String(b.status || "").toLowerCase();
          if (st.includes("cancel")) return false;
          const isUpcomingPt = /prebook|book|reserv|wait/i.test(st);
          const isSoloCompletedPt = !hasAnyCourseBookings && /complet/i.test(st);
          return (!b.actualStartDate || !b.appointmentTimeSlot) && (isUpcomingPt || isSoloCompletedPt);
        });
        if (unhydratedConsult && Svc.fetchRegistrationRowDetails) {
          Svc.fetchRegistrationRowDetails({ studentId: sId, booking: unhydratedConsult })
            .then((detRes) => {
              if (detRes && detRes.foundInRegistrations) {
                handleBookingDetailsLoaded(unhydratedConsult, detRes, finalRec);
              }
            })
            .catch(() => { });
        }
      } catch (e) {
        if (seq === searchSeqRef.current) fail(e);
      } finally {
        if (seq === searchSeqRef.current) {
          setLoading(false);
          setStep("");
        }
      }
    }

    async function runSearch() {
      if (!query.trim()) return;
      const mySeq = ++searchSeqRef.current;
      setError(null); setResults(null); setCurrent(null);
      if (!Svc.hasCookie()) {
        setError({ code: "NO_COOKIE", message: "Connect SAP before searching live records." });
        return;
      }
      setLoading(true);
      try {
        const { results: res } = await Svc.search(query, (msg) => {
          if (mySeq === searchSeqRef.current) setStep(msg);
        });
        if (mySeq !== searchSeqRef.current) return;
        setConn({ state: "connected", at: new Date() });

        if (!res || res.length === 0) {
          resultsRef.current = [];
          setResults([]);
          setLoading(false);
          setStep("");
          return;
        }

        // 1. Group this search result as a family context and display cards right away!
        const groupId = `fg_${Date.now()}_${mySeq}`;
        const normalizedRes = res.map((r) => {
          const sid = String(r.studentNumber || r.studentId || "").padStart(10, "0");
          return { ...r, studentNumber: sid, studentId: sid, familyGroupId: groupId };
        });
        const nextGroups = { ...(familyGroupsRef.current || {}), [groupId]: normalizedRes };
        familyGroupsRef.current = nextGroups;
        setFamilyGroups(nextGroups);
        const nextMap = { ...(studentFamilyMapRef.current || {}) };
        normalizedRes.forEach((r) => {
          if (r.studentNumber && r.studentNumber !== "0000000000") {
            nextMap[r.studentNumber] = groupId;
          }
        });
        studentFamilyMapRef.current = nextMap;
        setStudentFamilyMap(nextMap);

        resultsRef.current = normalizedRes;
        setResults(normalizedRes);
        setLoading(false);
        setStep("");

        // 2. Open first student right away with progressive background streaming!
        await openRow(normalizedRes[0], mySeq, false, { activeFamilyList: normalizedRes, familyGroupId: groupId });
        if (mySeq !== searchSeqRef.current) return;

        // Additional matches stay lightweight; fetch details only when selected.
      } catch (e) {
        if (mySeq === searchSeqRef.current) fail(e);
      } finally {
        if (mySeq === searchSeqRef.current) {
          setLoading(false);
          setStep("");
        }
      }
    }

    function pickFromRecent(rs) {
      if (!rs) return;
      const rsId = String(rs.studentNumber || rs.studentId || "").padStart(10, "0");
      const fgId = rs.familyGroupId || (studentFamilyMapRef.current && studentFamilyMapRef.current[rsId]) || "";
      const grp = fgId && familyGroupsRef.current ? familyGroupsRef.current[fgId] : null;
      const hasGrp = Array.isArray(grp) && grp.length > 0 && grp.some((m) => String(m.studentNumber || m.studentId || "").padStart(10, "0") === rsId);
      const nextRes = hasGrp ? grp : [{ ...rs, studentNumber: rsId, studentId: rsId }];
      resultsRef.current = nextRes;
      setResults(nextRes);
      setError(null);
      openRow(rs, searchSeqRef.current, false, { activeFamilyList: nextRes, familyGroupId: hasGrp ? fgId : "" });
    }

    async function refreshSession() {
      if (!Svc.hasCookie()) { setSettings(true); return; }
      setRefreshing(true); Svc.reset();
      try { await Svc.connect(); setConn({ state: "connected", at: new Date() }); setError(null); }
      catch (e) { fail(e); } finally { setRefreshing(false); }
    }

    // Deep link: http://localhost:8787/#q=<id|phone|email> runs the search on load
    useEffect(() => { if (query) runSearch(); }, []);

    const clear = () => {
      setQuery("");
      resultsRef.current = null;
      setResults(null);
      setCurrent(null);
      setCache({});
      try { sessionStorage.removeItem(STUDENT_CACHE_KEY); } catch (e) {}
      setBookingWorkspaces({});
      setRegDetailsCache({});
      setSeatCheckMap({});
      if (Svc.invalidateBalanceCache) Svc.invalidateBalanceCache();
      familyGroupsRef.current = {};
      setFamilyGroups({});
      studentFamilyMapRef.current = {};
      setStudentFamilyMap({});
      setError(null);
      inputRef.current && inputRef.current.focus();
    };

    function handleRebookCancelled(classesOrList) {
      const list = (Array.isArray(classesOrList) ? classesOrList : [classesOrList]).filter(Boolean);
      if (list.length === 0) return;
      const classItems = list.map((b) => (SAPC.cancelledBookingToClassItem ? SAPC.cancelledBookingToClassItem(b) : b));
      setBookingInitialClasses(classItems);
      openBookingForStudent(activeStudentId);
    }

    function handleBookingCompleted(bookedItems, meta = {}) {
      if (!current || !current.profile) return;
      const profile = current.profile;
      const sId = String(profile.studentId || profile.studentNumber || "").padStart(10, "0");
      const items = (Array.isArray(bookedItems) ? bookedItems : [bookedItems]).filter(Boolean);
      if (items.length === 0) return;

      const isWaitlist = (meta && meta.bookingAction === "waitlist") || false;
      if (!isWaitlist && SAPC.recordAgentReservationBatch) {
        SAPC.recordAgentReservationBatch(sId, items);
      }
      const statusStr = isWaitlist ? "Waitlisted" : "Reserved";
      const now = new Date();
      const todayStr = `${String(now.getDate()).padStart(2, "0")}.${String(now.getMonth() + 1).padStart(2, "0")}.${now.getFullYear()}`;
      const timeStr = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

      const newBookingRecords = items.map((cls) => {
        const courseCode = cls._courseCode || (model ? (model.recommendedBookingLevel || model.level) : "") || "COURSE";
        const centreName = cls._centreName || (meta && meta.centreName) || ((SAPC.TEACHING_CENTRES || []).find((c) => c.key === cls._centreKey) || {}).shortName || "Teaching Centre";
        const startD = cls.startDate || "";
        const endD = cls.endDate || "";
        const termIdentity = cls.termText || (cls.termNum && cls.termNum < 900 ? `Term ${cls.termNum}` : "") || "";
        const sessionParts = [cls.year || now.getFullYear(), termIdentity, startD, endD].filter(Boolean);
        const sessionText = sessionParts.join(" ");

        return {
          courseCode: courseCode,
          courseDescription: cls.className,
          classTitle: courseCode,
          className: cls.className,
          teacherName: cls.teacherName || "",
          teachingCentre: centreName.toLowerCase().includes("centre") ? centreName : `${centreName} Teaching Centre`,
          session: sessionText,
          bookingSource: "Live Registration",
          bookingType: isWaitlist ? "Waiting List" : "Reservation",
          status: statusStr,
          bookingDate: todayStr,
          bookingTime: timeStr,
          start: startD,
          end: endD,
          isNewlyBooked: true,
          _isNew: true,
          bookedAtTimestamp: Date.now(),
        };
      });

      // 1. Instantly update current.bookings so the Booking History tab updates IMMEDIATELY!
      const existing = current.bookings || [];
      const updatedBookings = [...newBookingRecords, ...existing];
      const updatedCurrent = {
        ...current,
        bookings: updatedBookings,
        fetchedAt: new Date(),
      };

      setCurrent(updatedCurrent);
      setCache((prev) => ({ ...prev, [sId]: updatedCurrent }));

      // 2. Switch tab to Booking History
      setStudentTab("history");

      // 3. Trigger Toast Notification
      const classTitles = items.map((c) => (SAPC.formatClassTime12h ? SAPC.formatClassTime12h(c.className) : c.className)).join(", ");
      setToast({
        id: Date.now(),
        type: "success",
        title: "Done! Booking Confirmed",
        message: items.length > 1
          ? `Successfully booked ${items.length} terms in SAP for ${SAPC.formatStudentName(profile.fullName)}.`
          : `Reserved in SAP: ${classTitles}`,
        items: items,
      });

      if (Svc.invalidateBalanceCache) Svc.invalidateBalanceCache(sId);
      // 4. Background re-sync with SAP: fetch authoritative updated booking list without blocking the UI
      setTimeout(async () => {
        try {
          const freshData = await Svc.openStudent({ ...profile, studentNumber: sId });
          if (freshData && freshData.bookings) {
            const bookedNames = new Set(items.map((it) => it.className));
            const mergedBookings = (freshData.bookings || []).map((b) => {
              if (bookedNames.has(b.className)) {
                return { ...b, isNewlyBooked: true, _isNew: true };
              }
              return b;
            });
            const mergedCurrent = {
              ...freshData,
              bookings: mergedBookings.length > 0 ? mergedBookings : updatedBookings,
            };
            setCache((prev) => ({ ...prev, [sId]: mergedCurrent }));
            setCurrent((curr) => {
              if (curr && curr.profile && String(curr.profile.studentId).padStart(10, "0") === sId) {
                return mergedCurrent;
              }
              return curr;
            });
          }
        } catch (e) {
          console.warn("Background history sync after booking completed with note:", e);
        }
      }, 600);
    }

    const getRegDetailKey = (sId, b) =>
      `${String(sId || "").padStart(10, "0")}|${(b && b.className) || ""}|${(b && b.session) || ""}|${(b && b.status) || ""}`;

    function handleBookingDetailsLoaded(booking, res, baseRecOverride = null) {
      const targetRec = baseRecOverride || current;
      if (!targetRec || !targetRec.profile || !res) return;
      const sId = String(targetRec.profile.studentId || targetRec.profile.studentNumber || "").padStart(10, "0");
      const key = getRegDetailKey(sId, booking);
      setRegDetailsCache((prev) => ({ ...prev, [key]: res }));

      const cd = (res.details && res.details.courseDetails) || {};
      const ch = (res.details && res.details.changeData) || {};
      const pt = (res.details && res.details.placementTest) || {};
      const matched = res.matchedRow || {};
      const regRows = Array.isArray(res.registrations) ? res.registrations : [];
      const actualStart = pt.date || cd.begin || matched.startDate || "";
      const actualEnd = pt.date || cd.end || matched.endDate || "";
      const ptTimeSlot = pt.timeSlot || "";
      const ptAttendance = pt.attendanceStatus || "";
      const createdDate = (ch.created && ch.created.date) || "";
      const createdTime = (ch.created && ch.created.time) || "";

      const normClsKey = (s) =>
        String(s || "")
          .replace(/(\d{1,2}):(\d{2})\s*(am|pm)/gi, (_, h, m, mer) => {
            let hr = parseInt(h, 10);
            if (/pm/i.test(mer) && hr < 12) hr += 12;
            if (/am/i.test(mer) && hr === 12) hr = 0;
            return `${String(hr).padStart(2, "0")}:${m}`;
          })
          .replace(/\.{2,}$|…$/, "")
          .replace(/[\s\-_/–—\(\):]+/g, "")
          .toLowerCase();
      const begLetter = (s) => String(s || "").match(/\bbeg\s*([a-e])\b/i)?.[1]?.toLowerCase() || "";

      const applyUpdates = (bookingsArr) => {
        let didChange = false;
        const nextList = (bookingsArr || []).map((b) => {
          const isClickedRow =
            b.className === booking.className &&
            b.session === booking.session &&
            b.status === booking.status;
          if (isClickedRow && (actualStart || actualEnd || ptTimeSlot || ptAttendance || createdDate)) {
            didChange = true;
            return {
              ...b,
              actualStartDate: actualStart || b.actualStartDate,
              actualEndDate: actualEnd || b.actualEndDate,
              appointmentTimeSlot: ptTimeSlot || b.appointmentTimeSlot,
              attendanceStatus: ptAttendance || b.attendanceStatus,
              bookingDate: b.bookingDate || createdDate || b.bookingDate,
              bookingTime: b.bookingTime || createdTime || b.bookingTime,
            };
          }
          // Backfill ALL matching active rows returned in SAP LIST_VIEW in the same pass
          if (regRows.length > 0 && b.className) {
            const bKey = normClsKey(b.className);
            const bBeg = begLetter(b.className);
            const bSt = String(b.status || "").toLowerCase();
            const rowHit = regRows.find((r) => {
              const rKey = normClsKey(r.className);
              if (!rKey || !bKey) return false;
              const rBeg = begLetter(r.className);
              if (bBeg && rBeg && bBeg !== rBeg) return false;
              const clsOk = bKey.startsWith(rKey) || rKey.startsWith(bKey);
              const stOk = !bSt || !r.status || r.status.toLowerCase() === bSt;
              return clsOk && stOk;
            });
            if (rowHit && (rowHit.startDate || rowHit.endDate)) {
              if (b.actualStartDate !== rowHit.startDate || b.actualEndDate !== rowHit.endDate) {
                didChange = true;
                return {
                  ...b,
                  actualStartDate: rowHit.startDate || b.actualStartDate,
                  actualEndDate: rowHit.endDate || b.actualEndDate,
                };
              }
            }
          }
          return b;
        });
        return { didChange, nextList };
      };

      setCache((prev) => {
        const base = prev[sId] || targetRec;
        const { didChange, nextList } = applyUpdates(base.bookings);
        if (!didChange) return prev;
        return { ...prev, [sId]: { ...base, bookings: nextList } };
      });

      setCurrent((curr) => {
        if (!curr || !curr.profile || String(curr.profile.studentId || "").padStart(10, "0") !== sId) return curr;
        const { didChange, nextList } = applyUpdates(curr.bookings);
        return didChange ? { ...curr, bookings: nextList } : curr;
      });

      setSelectedBookingDetail((sel) => {
        if (!sel) return sel;
        if (sel.className === booking.className && sel.session === booking.session && sel.status === booking.status) {
          return {
            ...sel,
            actualStartDate: actualStart || sel.actualStartDate,
            actualEndDate: actualEnd || sel.actualEndDate,
            appointmentTimeSlot: ptTimeSlot || sel.appointmentTimeSlot,
            attendanceStatus: ptAttendance || sel.attendanceStatus,
            bookingDate: sel.bookingDate || createdDate || sel.bookingDate,
            bookingTime: sel.bookingTime || createdTime || sel.bookingTime,
          };
        }
        return sel;
      });
    }

    function handleSelectRegistrationRow(row) {
      if (!row || !current) return;
      const norm = (s) =>
        String(s || "").replace(/\.{2,}$|…$/, "").replace(/[\s\-_/–—\(\):]+/g, "").toLowerCase();
      const rKey = norm(row.className);
      const rBeg = String(row.className || "").match(/\bbeg\s*([a-e])\b/i)?.[1]?.toLowerCase() || "";
      const match = (current.bookings || []).find((b) => {
        const bKey = norm(b.className);
        const bBeg = String(b.className || "").match(/\bbeg\s*([a-e])\b/i)?.[1]?.toLowerCase() || "";
        if (bBeg && rBeg && bBeg !== rBeg) return false;
        return rKey && bKey && (bKey.startsWith(rKey) || rKey.startsWith(bKey)) &&
          (!row.status || !b.status || b.status.toLowerCase() === row.status.toLowerCase());
      });
      setSelectedBookingDetail(
        match || {
          courseCode: row.course || "",
          courseDescription: row.courseAndSession || row.className || "",
          className: row.className || "",
          session: row.courseAndSession || "",
          bookingSource: row.bookingSource || "",
          status: row.status || "",
          actualStartDate: row.startDate || "",
          actualEndDate: row.endDate || "",
        }
      );
    }

    async function handleRefreshBalance() {
      if (!current || !current.profile || balanceRefreshing) return;
      const sId = String(current.profile.studentId || "").padStart(10, "0");
      if (!sId || sId === "0000000000") return;
      setBalanceRefreshing(true);
      try {
        const freshBal = await Svc.fetchStudentAccountBalance(sId, null, true);
        if (freshBal) {
          const cleanBal = { ...freshBal, loading: false };
          setCurrent((curr) => {
            if (!curr || !curr.profile || String(curr.profile.studentId || "").padStart(10, "0") !== sId) return curr;
            return { ...curr, profile: { ...curr.profile, accountBalance: cleanBal } };
          });
          setCache((prev) => {
            const base = prev[sId];
            if (!base || !base.profile) return prev;
            return { ...prev, [sId]: { ...base, profile: { ...base.profile, accountBalance: cleanBal } } };
          });
        }
      } catch (e) {
        console.warn("Balance refresh failed:", e);
      } finally {
        setBalanceRefreshing(false);
      }
    }

    async function handleCheckSeats(booking, forceRefresh = false) {
      if (!booking || !current || !current.profile || !Svc.checkClassSeatAvailability) return;
      const sId = String(current.profile.studentId || current.profile.studentNumber || "").padStart(10, "0");
      const key = SAPC.getBookingRebookKey ? SAPC.getBookingRebookKey(booking) : `${booking.className}|${booking.status}`;
      setSeatCheckMap((prev) => ({
        ...prev,
        [key]: { ...(prev[key] || {}), studentId: sId, loading: true, error: "" },
      }));
      try {
        const result = await Svc.checkClassSeatAvailability({
          studentId: sId,
          booking,
          forceRefresh: forceRefresh || Boolean(seatCheckMap[key] && seatCheckMap[key].result),
        });
        setSeatCheckMap((prev) => ({
          ...prev,
          [key]: { studentId: sId, loading: false, result, error: "" },
        }));
      } catch (err) {
        setSeatCheckMap((prev) => ({
          ...prev,
          [key]: { studentId: sId, loading: false, result: prev[key] && prev[key].result, error: err.message || "Failed to check seat availability" },
        }));
      }
    }

    function handleBookAvailableSeat(matchedClass) {
      if (!matchedClass) return;
      setSelectedBookingDetail(null);
      setBookingInitialClasses([matchedClass]);
      openBookingForStudent(activeStudentId);
    }

    const rebookableInfo = useMemo(() => {
      if (!current || !Array.isArray(current.bookings) || !SAPC.findRecentCancelledBookings) {
        return { allCancelled: [], latestBatch: [], rebookableKeys: new Set(), latestDate: null, count: 0 };
      }
      const sId = current.profile ? current.profile.studentId || current.profile.studentNumber : "";
      return SAPC.findRecentCancelledBookings(current.bookings, sId);
    }, [current]);

    const ctx = { query, setQuery, runSearch, clear, loading, step, error, setError, results, current, model, pricing, rebookableInfo, seatCheckMap, onCheckSeats: handleCheckSeats, onBookAvailableSeat: handleBookAvailableSeat, inputRef, cache,
      recentStudents,
      pick: (r) => openRow(r), onPickRecent: pickFromRecent, openSettings: () => setSettings(true),
      bookingOpen, onToggleBooking: () => bookingOpen ? closeBookingForStudent(activeStudentId) : openBookingForStudent(activeStudentId),
      onRebookCancelled: handleRebookCancelled,
      onInspectBooking: (b) => setSelectedBookingDetail(b),
      onRefreshBalance: handleRefreshBalance,
      balanceRefreshing,
      setPage,
      studentTab, setStudentTab };

    return html`<div className="h-full flex flex-col">
      <${Header} conn=${conn} onRefresh=${refreshSession} onSettings=${() => setSettings(true)} onOpenBooking=${() => openBookingForStudent(activeStudentId)} hasStudent=${Boolean(current && current.profile)} refreshing=${refreshing} syncStatus=${syncStatus} />
      <div className="flex flex-1 min-h-0">
        <${Sidebar} page=${page} setPage=${setPage} />
        <main className="page-enter flex-1 min-w-0 p-4 overflow-auto scroll-thin" style=${{ background: "var(--surface)" }}>
          ${page === "lookup" && html`<${LookupScreen} ctx=${ctx} />`}
          ${page === "pricing" && html`<${PricingScreen} model=${model} current=${current} pricing=${pricing} onBackToLookup=${() => setPage("lookup")} />`}
          ${page === "mapping" && html`<${MappingScreen} model=${model} current=${current} />`}
        </main>
      </div>
      ${selectedBookingDetail && current && current.profile && RegistrationDetailsModal && html`<${RegistrationDetailsModal}
        booking=${selectedBookingDetail}
        studentId=${current.profile.studentId}
        studentName=${SAPC.formatStudentName(current.profile.fullName)}
        accountBalance=${current.profile.accountBalance}
        allBookings=${current.bookings}
        cachedResult=${regDetailsCache[getRegDetailKey(current.profile.studentId, selectedBookingDetail)] || null}
        seatCheckInfo=${seatCheckMap[SAPC.getBookingRebookKey ? SAPC.getBookingRebookKey(selectedBookingDetail) : ""] || null}
        onCheckSeats=${() => handleCheckSeats(selectedBookingDetail, true)}
        onBookAvailableSeat=${handleBookAvailableSeat}
        onDetailsLoaded=${(res) => handleBookingDetailsLoaded(selectedBookingDetail, res)}
        onSelectRow=${handleSelectRegistrationRow}
        onRebook=${handleRebookCancelled}
        canRebook=${Boolean(rebookableInfo && rebookableInfo.rebookableKeys && SAPC.getBookingRebookKey && rebookableInfo.rebookableKeys.has(SAPC.getBookingRebookKey(selectedBookingDetail)))}
        onClose=${() => setSelectedBookingDetail(null)}
      />`}
      ${bookingOpen && activeStudentId && global.BookingModal && html`<${global.BookingModal}
        key=${activeStudentId}
        current=${current}
        model=${model}
        pricing=${pricing}
        initialClasses=${bookingInitialClasses}
        savedWorkspace=${activeWorkspace}
        otherChildrenWorkspaces=${otherChildrenWorkspaces}
        familyChildren=${familyChildrenList}
        onSwitchStudent=${(childRow, opts = {}) => {
          if (!childRow) return;
          const targetId = String(childRow.studentNumber || childRow.studentId || "").padStart(10, "0");
          if (opts && opts.openModal && targetId) {
            openBookingForStudent(targetId);
          }
          openRow(childRow);
        }}
        onWorkspaceChange=${(patch) => updateBookingWorkspace(activeStudentId, patch)}
        onClose=${() => { closeBookingForStudent(activeStudentId); setBookingInitialClasses(null); }}
        onBookingCompleted=${(items, meta) => handleBookingCompleted(items, meta)}
      />`}
      ${settings && html`<${SettingsModal}
        onClose=${() => setSettings(false)}
        onSaved=${(connectedSession) => {
          setSettings(false);
          if (connectedSession) {
            setConn({ state: "connected", at: new Date() });
            setError(null);
          } else {
            Svc.reset();
            setConn({ state: "idle" });
            setError(null);
          }
        }} />`}
      ${toast && html`
        <div className="fixed bottom-6 right-6 z-[100] max-w-[440px] bg-slate-900/95 backdrop-blur-md text-white p-4 rounded-[14px] shadow-2xl border border-emerald-500/40 flex items-start gap-3 toast-slide">
          <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-400 grid place-items-center shrink-0 mt-0.5">
            <${Icon} name="check" size=${20} className="stroke-[2.5]" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-[14px] flex items-center gap-2">
              <span>${toast.title || "Done!"}</span>
              <span className="pill pill-green !text-[10px] !py-0 font-bold uppercase tracking-wider">Done ✓</span>
            </div>
            <div className="text-[12px] text-slate-300 mt-1 leading-snug">${toast.message}</div>
            ${toast.items && toast.items.length > 0 && html`
              <div className="mt-2 space-y-1">
                ${toast.items.map((it, idx) => html`
                  <div key=${idx} className="flex items-center gap-1.5 text-[11px] text-emerald-300 font-medium truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span>
                    <span className="truncate">${it.className}</span>
                    ${it.startDate && html`<span className="text-slate-400 text-[10px] num">(${fmtDate(it.startDate)})</span>`}
                  </div>
                `)}
              </div>
            `}
          </div>
          <button type="button" onClick=${() => setToast(null)} className="text-slate-400 hover:text-white p-1 rounded hover:bg-white/10 transition-colors">
            <${Icon} name="x" size=${14} />
          </button>
        </div>
      `}
    </div>`;
  }

  ReactDOM.createRoot(document.getElementById("root")).render(html`<${App} />`);
})(window);
