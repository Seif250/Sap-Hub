// ============================================================================
// SAP Gateway OData Fast Service Layer (prd-sap.sms.britishcouncil.org)
// Extends window.SapService.odata using the existing SAP-Hub proxy bridge:
//   - Z_ATTENDENCE_TRACKING_SRV (PersonsEventsSet, Events, StudentSet, SessionOfOfferingSet)
//   - ZCM_C_CADOCUMENTBPITEMKPI2_CDS (FPL9 Contract Accounting OData fallback)
// ============================================================================
(function (global) {
  const SAP = global.SAPClient;
  const Svc = global.SapService;
  if (!SAP || !Svc || !Svc._internal) return;

  const { proxy } = Svc._internal;

  const ODATA_BASE = `${SAP.SAP_ORIGIN}/sap/opu/odata/sap`;
  const ATTENDANCE_SVC = `${ODATA_BASE}/Z_ATTENDENCE_TRACKING_SRV`;
  const FPL9_KPI2_SVC = `${ODATA_BASE}/ZCM_C_CADOCUMENTBPITEMKPI2_CDS`;

  const UNIQUE_EGYPT_CENTRES = [
    { key: "05001351", code: "AGU", name: "Agouza" },
    { key: "05001353", code: "CTS", name: "CityStars" },
    { key: "05001355", code: "OCT", name: "6th of October" },
    { key: "05001352", code: "HEL", name: "Heliopolis" },
    { key: "05001677", code: "AIS", name: "New Cairo" },
    { key: "05001354", code: "ALX", name: "Alexandria" },
  ];

  const FPL9_SELECT_FIELDS = [
    "BusinessPartner",
    "ContractAccount",
    "CAContract",
    "CADocumentNumber",
    "CABPItemNumber",
    "CABPItemText",
    "CADocumentType",
    "CAAmountInTransactionCurrency",
    "TransactionCurrency",
    "CAAmountInLocalCurrency",
    "CompanyCodeCurrency",
    "IsItemOpen",
    "CAClearingStatus",
    "CAClearingDate",
    "CAClearingDocumentNumber",
    "CAClearingReason",
    "DueDate",
    "CANetDueDate",
    "DocumentDate",
    "CAPostingDate",
    "CAPaymentMethod",
    "CourseShortName",
    "CourseName",
    "AcadSessionText",
    "OObjid",
  ].join(",");

  const CLASSES_TTL_MS = 5 * 60 * 1000;
  const SCHEDULE_TTL_MS = 10 * 60 * 1000;
  const SESSIONS_TTL_MS = 30 * 60 * 1000;
  const DIRECTORY_TTL_MS = 30 * 60 * 1000;

  const classesCache = new Map();     // `${centreKey}|${year}` -> { data, ts }
  const classesInFlight = new Map();  // `${centreKey}|${year}` -> Promise
  const scheduleCache = new Map();    // eventId -> { data, ts }
  const directoryCache = new Map();   // year -> { data, ts }
  const directoryInFlight = new Map();
  let sessionsCache = null;           // { data, ts }

  function escapeODataLiteral(val) {
    return String(val === null || val === undefined ? "" : val).replace(/'/g, "''");
  }

  function parseODataDate(raw) {
    if (!raw) return "";
    const m = String(raw).match(/\/Date\((-?\d+)(?:[+-]\d+)?\)\//);
    if (!m) return String(raw);
    const d = new Date(Number(m[1]));
    if (Number.isNaN(d.getTime())) return "";
    return d.toISOString().slice(0, 10);
  }

  function formatSapDotDate(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || "";
    const [y, m, d] = isoDate.split("-");
    return `${d}.${m}.${y}`;
  }

  function parseODataTime(raw) {
    if (!raw) return "";
    const m = String(raw).match(/^PT(\d+)H(\d+)M(?:(\d+)S)?$/i);
    if (!m) return String(raw);
    return `${m[1].padStart(2, "0")}:${m[2].padStart(2, "0")}`;
  }

  async function resolveCookie(explicitCookie) {
    let ck = explicitCookie || SAP.parsePastedAuth(Svc.getCookie()).cookie;
    if (!ck) {
      const synced = await Svc.fetchServerSyncedCookie();
      if (synced && synced.cookie) {
        ck = SAP.parsePastedAuth(synced.cookie).cookie;
      }
    }
    return ck || "";
  }

  async function odataGetJson(url, explicitCookie) {
    const cookie = await resolveCookie(explicitCookie);
    if (!cookie) {
      throw new Error("No active SAP cookie available for OData request.");
    }
    const res = await proxy({ url, method: "GET", cookie });
    if (!res || !res.ok || !res.body) {
      const status = res ? res.status : "network";
      throw new Error(`SAP OData request failed (${status}): ${(res && res.error) || ""}`.trim());
    }
    const bodyStr = String(res.body).trim();
    if (!bodyStr.startsWith("{") && !bodyStr.startsWith("[")) {
      if (bodyStr.includes("SAMLRequest") || /<html/i.test(bodyStr)) {
        throw new Error("SAP session expired during OData request. Please sign in again.");
      }
      throw new Error("Unexpected non-JSON OData response from SAP.");
    }
    return JSON.parse(bodyStr);
  }

  /**
   * Fetch all classes for a single Teaching Centre and Academic Year (~350-430ms, ZERO Web Dynpro lock).
   */
  async function getCentreClasses({ centreKey, academicYear = "2026", forceRefresh = false, cookie } = {}) {
    const rawKey = String(centreKey || "05001351").replace(/_KLS$/i, "");
    const year = String(academicYear || "2026").trim();
    const cacheKey = `${rawKey}|${year}`;

    if (!forceRefresh) {
      const hit = classesCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < CLASSES_TTL_MS) {
        return hit.data;
      }
      if (classesInFlight.has(cacheKey)) {
        return classesInFlight.get(cacheKey);
      }
    }

    const work = (async () => {
      const filter = `OObjid eq '${escapeODataLiteral(rawKey)}' and AcademicYear eq '${escapeODataLiteral(year)}'`;
      const url = `${ATTENDANCE_SVC}/PersonsEventsSet?$filter=${encodeURIComponent(filter)}&$format=json`;
      const json = await odataGetJson(url, cookie);
      const rows = (json && json.d && Array.isArray(json.d.results)) ? json.d.results : [];
      const mapped = rows.map((row) => ({
        eventId: String(row.EOtjid || ""),
        centreKey: String(row.OObjid || rawKey),
        centreShort: String(row.OShort || ""),
        academicYear: String(row.AcademicYear || year),
        academicPeriod: String(row.AcademicPeriod || ""),
        courseCode: String(row.SmShort || ""),
        courseName: String(row.SmStext || ""),
        classCode: String(row.EShort || ""),
        classTitle: String(row.EStext || ""),
        enrolledCount: Number(row.Groupsize) || 0,
        teacherName: String(row.PFullname || ""),
        nextSessionDate: parseODataDate(row.NextAppointmentDate),
      }));
      classesCache.set(cacheKey, { data: mapped, ts: Date.now() });
      return mapped;
    })();

    classesInFlight.set(cacheKey, work);
    try {
      return await work;
    } finally {
      classesInFlight.delete(cacheKey);
    }
  }

  /**
   * Fetch all 6 Egypt Teaching Centres in parallel (~800ms total for ~1,878 classes!).
   * Returns { byCentreKey: { "05001351": [...], ... }, allClasses: [...], fetchedAt }.
   */
  async function getAllEgyptClasses({ academicYear = "2026", forceRefresh = false, cookie } = {}) {
    const year = String(academicYear || "2026").trim();
    const settled = await Promise.all(
      UNIQUE_EGYPT_CENTRES.map(async (c) => {
        try {
          const list = await getCentreClasses({ centreKey: c.key, academicYear: year, forceRefresh, cookie });
          return { key: c.key, list, ok: true };
        } catch (err) {
          return { key: c.key, list: [], ok: false, error: err.message };
        }
      })
    );

    const byCentreKey = {};
    const allClasses = [];
    for (const item of settled) {
      byCentreKey[item.key] = item.ok ? item.list : null;
      if (item.ok && item.list.length > 0) {
        allClasses.push(...item.list);
      }
    }
    return { byCentreKey, allClasses, year, fetchedAt: Date.now() };
  }

  /**
   * Safe matcher used by searchAllBranchesSchedules() to check if OData shows any class
   * for a branch's resolved courseCode/courseSuffix (conservative: returns true on empty/unknown data so it never false-skips!).
   */
  function branchHasCourseInOData(centreClasses, courseCode, courseSuffix) {
    if (!Array.isArray(centreClasses) || centreClasses.length === 0) {
      return true; // Never skip when OData returned no classes for the centre/year
    }
    const codeNorm = String(courseCode || "").trim().toLowerCase();
    const sufNorm = String(courseSuffix || "").trim().toLowerCase();
    if (!codeNorm && !sufNorm) return true;

    const codeBase = codeNorm.replace(/\s+/g, " ");
    const sufBase = sufNorm.replace(/\s+/g, " ");
    // Handle IELTS variant ("AGU-IELTS" vs "AGU-IELTS AD") and LTWT / EY aliases
    const isIelts = /\bielts\b/i.test(sufBase || codeBase);
    const isLtwt = /\bltwt\b/i.test(sufBase || codeBase);

    return centreClasses.some((cls) => {
      const cCode = String(cls.courseCode || "").trim().toLowerCase().replace(/\s+/g, " ");
      const cTitle = String(cls.classTitle || "").trim().toLowerCase();
      if (!cCode && !cTitle) return false;
      if (codeBase && (cCode === codeBase || cCode.startsWith(codeBase))) return true;
      if (sufBase && (cCode.endsWith(`-${sufBase}`) || cCode.includes(`-${sufBase} `) || cCode === sufBase)) return true;
      if (isIelts && /\bielts\b/i.test(`${cCode} ${cTitle}`)) return true;
      if (isLtwt && /\b(ltwt|timmy|ducks|owls|early\s*years)\b/i.test(`${cCode} ${cTitle}`)) return true;
      return false;
    });
  }

  /**
   * Fetch individual session dates & start/end times for a specific class (~160ms).
   */
  async function getClassSchedule(eventId, { forceRefresh = false, cookie } = {}) {
    const eid = String(eventId || "").trim();
    if (!eid) return [];
    if (!forceRefresh) {
      const hit = scheduleCache.get(eid);
      if (hit && Date.now() - hit.ts < SCHEDULE_TTL_MS) return hit.data;
    }
    const url = `${ATTENDANCE_SVC}/PersonsEventsSet('${encodeURIComponent(escapeODataLiteral(eid))}')/Events?$format=json`;
    const json = await odataGetJson(url, cookie);
    const rows = (json && json.d && Array.isArray(json.d.results)) ? json.d.results : [];
    const mapped = rows.map((row) => ({
      eventId: String(row.EOtjid || eid),
      date: parseODataDate(row.StartDate),
      startTime: parseODataTime(row.StartTime),
      endTime: parseODataTime(row.EndTime),
      completed: Boolean(row.Completed),
      futureDate: Boolean(row.FutureDate),
      description: String(row.Description || ""),
    }));
    scheduleCache.set(eid, { data: mapped, ts: Date.now() });
    return mapped;
  }

  /**
   * Fetch all academic sessions / periods (~140ms).
   */
  async function getSessions({ forceRefresh = false, cookie } = {}) {
    if (!forceRefresh && sessionsCache && Date.now() - sessionsCache.ts < SESSIONS_TTL_MS) {
      return sessionsCache.data;
    }
    const url = `${ATTENDANCE_SVC}/SessionOfOfferingSet?$format=json`;
    const json = await odataGetJson(url, cookie);
    const rows = (json && json.d && Array.isArray(json.d.results)) ? json.d.results : [];
    const mapped = rows.map((row) => ({
      academicYear: String(row.AcademicYear || ""),
      academicPeriod: String(row.AcademicPeriod || ""),
      label: String(row.AcademicPeriodT || ""),
      startDate: parseODataDate(row.Begda),
      endDate: parseODataDate(row.Endda),
    }));
    sessionsCache = { data: mapped, ts: Date.now() };
    return mapped;
  }

  /**
   * Direct key read for a single student by Student ID (~285ms).
   */
  async function getStudentById(studentNumber, { cookie } = {}) {
    const padded = String(studentNumber || "").replace(/\D/g, "").padStart(10, "0");
    if (!padded || padded === "0000000000") return null;
    const url = `${ATTENDANCE_SVC}/StudentSet(AcademicYear='0000',AcademicPeriod='000',StudentNumber='${padded}')?$format=json`;
    const json = await odataGetJson(url, cookie);
    const row = json && json.d;
    if (!row) return null;
    return {
      studentNumber: String(row.StudentNumber || padded),
      objectId: String(row.StOtjid || ""),
      firstName: SAP.formatStudentName(row.FirstName || ""),
      lastName: SAP.formatStudentName(row.LastName || ""),
      fullName: SAP.formatStudentName(row.FullName || `${row.FirstName || ""} ${row.LastName || ""}`),
      nickname: String(row.Nickname || ""),
      matchcode: String(row.FullMatchcodeName || ""),
    };
  }

  /**
   * Load the full 2026 student directory (~28k students in ~3.4s, cached 30m) for instant 0ms local search.
   */
  async function getStudentDirectory({ academicYear = "2026", forceRefresh = false, cookie } = {}) {
    const year = String(academicYear || "2026").trim();
    if (!forceRefresh) {
      const hit = directoryCache.get(year);
      if (hit && Date.now() - hit.ts < DIRECTORY_TTL_MS) return hit.data;
      if (directoryInFlight.has(year)) return directoryInFlight.get(year);
    }

    const work = (async () => {
      const filter = `AcademicYear eq '${escapeODataLiteral(year)}'`;
      const url = `${ATTENDANCE_SVC}/StudentSet?$filter=${encodeURIComponent(filter)}&$format=json`;
      const json = await odataGetJson(url, cookie);
      const rows = (json && json.d && Array.isArray(json.d.results)) ? json.d.results : [];
      const mapped = rows.map((row) => ({
        studentNumber: String(row.StudentNumber || ""),
        objectId: String(row.StOtjid || ""),
        firstName: String(row.FirstName || ""),
        lastName: String(row.LastName || ""),
        fullName: String(row.FullName || `${row.FirstName || ""} ${row.LastName || ""}`).trim(),
        searchKey: `${row.StudentNumber || ""} ${row.FullName || ""} ${row.FullMatchcodeName || ""}`.toLowerCase(),
      }));
      directoryCache.set(year, { data: mapped, ts: Date.now() });
      return mapped;
    })();

    directoryInFlight.set(year, work);
    try {
      return await work;
    } finally {
      directoryInFlight.delete(year);
    }
  }

  /**
   * Instant (<2ms) local search across the cached student directory (returns [] if not loaded yet).
   */
  function searchStudentsLocal(query, { academicYear = "2026", limit = 15 } = {}) {
    const q = String(query || "").trim().toLowerCase();
    if (q.length < 2) return [];
    const hit = directoryCache.get(String(academicYear || "2026"));
    if (!hit || !Array.isArray(hit.data)) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const out = [];
    for (const s of hit.data) {
      if (tokens.every((t) => s.searchKey.includes(t))) {
        out.push({
          studentNumber: s.studentNumber,
          studentId: s.studentNumber,
          firstName: SAP.formatStudentName(s.firstName),
          lastName: SAP.formatStudentName(s.lastName),
          fullName: SAP.formatStudentName(s.fullName),
        });
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  /**
   * Fetch raw FPL9 financial account items via ZCM_C_CADOCUMENTBPITEMKPI2_CDS (~1.6s, zero GUI slots).
   */
  async function getAccountItems(businessPartnerId, { dateFunction = "TODAY", openOnly = false, cookie } = {}) {
    const cleanBp = String(businessPartnerId || "").replace(/\D/g, "").replace(/^0+/, "");
    if (!cleanBp) return [];
    const filterParts = [`BusinessPartner eq '${escapeODataLiteral(cleanBp)}'`];
    if (openOnly) filterParts.push(`IsItemOpen eq 'Y'`);
    const url =
      `${FPL9_KPI2_SVC}/ZCM_C_CADOCUMENTBPITEMKPI2(P_DateFunction='${escapeODataLiteral(dateFunction)}')/Results` +
      `?$filter=${encodeURIComponent(filterParts.join(" and "))}` +
      `&$select=${encodeURIComponent(FPL9_SELECT_FIELDS)}` +
      `&$format=json`;
    const json = await odataGetJson(url, cookie);
    const rows = (json && json.d && Array.isArray(json.d.results)) ? json.d.results : [];
    return rows.map((row) => ({
      businessPartner: String(row.BusinessPartner || cleanBp),
      contractAccount: String(row.ContractAccount || ""),
      contract: String(row.CAContract || ""),
      documentNumber: String(row.CADocumentNumber || ""),
      itemNumber: String(row.CABPItemNumber || ""),
      itemText: String(row.CABPItemText || ""),
      documentType: String(row.CADocumentType || ""),
      amount: Number(row.CAAmountInTransactionCurrency || 0),
      currency: String(row.TransactionCurrency || "EGP"),
      localAmount: Number(row.CAAmountInLocalCurrency || 0),
      localCurrency: String(row.CompanyCodeCurrency || "EGP"),
      isOpen: row.IsItemOpen === "Y" || row.IsItemOpen === "X" || row.IsItemOpen === true,
      clearingStatus: String(row.CAClearingStatus || ""),
      clearingDate: parseODataDate(row.CAClearingDate),
      clearingDocument: String(row.CAClearingDocumentNumber || ""),
      clearingReason: String(row.CAClearingReason || ""),
      dueDate: parseODataDate(row.DueDate || row.CANetDueDate),
      documentDate: parseODataDate(row.DocumentDate || row.CAPostingDate),
      paymentMethod: String(row.CAPaymentMethod || ""),
      courseCode: String(row.CourseShortName || ""),
      courseName: String(row.CourseName || ""),
      academicSession: String(row.AcadSessionText || ""),
      centreKey: String(row.OObjid || ""),
    }));
  }

  /**
   * Converts ZCM_C_CADOCUMENTBPITEMKPI2_CDS items into the exact SAPClient.parseAccountBalance() contract
   * so it can serve as a seamless drop-in fallback when WebGUI FPL9 is unavailable.
   */
  function toAccountBalanceResult(items) {
    const list = Array.isArray(items) ? items : [];
    const currency = (list[0] && list[0].currency) || "EGP";

    if (list.length === 0) {
      return {
        open: 0,
        debit: 0,
        credit: 0,
        totalPaidNet: 0,
        formattedTotalPaid: `0 ${currency}`,
        currency,
        isCredit: false,
        isDebt: false,
        isSettled: true,
        noPostingsYet: true,
        hasTotalRow: true,
        hasMoreRows: false,
        amount: 0,
        formatted: `0 ${currency}`,
        payments: [],
        openItems: [],
        lineItems: [],
        fetchedFromSap: true,
        source: "odata",
      };
    }

    let totalDebit = 0;
    let totalCredit = 0;
    let totalOpen = 0;

    const lineItems = list.map((it, idx) => {
      const amt = Number(it.amount) || 0;
      const debit = amt > 0 ? amt : 0;
      const credit = amt < 0 ? Math.abs(amt) : 0;
      const openVal = it.isOpen ? amt : 0;
      totalDebit += debit;
      totalCredit += credit;
      totalOpen += openVal;

      const postedDot = formatSapDotDate(it.documentDate);
      const dueDot = formatSapDotDate(it.dueDate);
      const isPaymentLine = amt < 0 || /^(?:CP|P\d|OP|CC|BT|DC|DP)$/i.test(it.documentType || "");

      return {
        rowIndex: idx + 1,
        statusIcon: it.isOpen ? "Open" : "Cleared",
        postedDate: postedDot,
        dateNum: SAP.parseSapDateToNum(postedDot),
        year: it.documentDate ? it.documentDate.slice(0, 4) : "",
        session: it.academicSession || "",
        classCourse: it.courseCode || it.courseName || "",
        regNo: it.contract || "",
        currency: it.currency || currency,
        debit: Math.round(debit * 100) / 100,
        credit: Math.round(credit * 100) / 100,
        open: Math.round(openVal * 100) / 100,
        dueDate: dueDot,
        feeNo: it.itemNumber || "",
        feeText: it.itemText || it.courseName || "",
        docType: it.documentType || "",
        mainTrans: "",
        subTrans: "",
        docNo: it.documentNumber || "",
        clearingDoc: it.clearingDocument || "",
        isPaymentLine,
      };
    });

    const paymentGroups = new Map();
    lineItems.forEach((it) => {
      if (!it.isPaymentLine) return;
      const key = it.docNo || `${it.postedDate}|${it.docType}|${it.rowIndex}`;
      if (!paymentGroups.has(key)) {
        paymentGroups.set(key, {
          docNo: it.docNo || "—",
          postedDate: it.postedDate || "",
          dateNum: it.dateNum || 0,
          docType: it.docType || "",
          methodLabel: it.docType || "Payment",
          currency: it.currency || currency,
          sumCredit: 0,
          sumDebit: 0,
          openAmount: 0,
          coursesSet: new Set(),
          regSet: new Set(),
          lineCount: 0,
          clearingDoc: it.clearingDoc || "",
        });
      }
      const g = paymentGroups.get(key);
      g.sumCredit += it.credit || 0;
      g.sumDebit += it.debit || 0;
      g.openAmount += it.open || 0;
      g.lineCount += 1;
      if (it.classCourse) g.coursesSet.add(it.classCourse);
      if (it.regNo) g.regSet.add(it.regNo);
    });

    const fmtAmt = (val, cur, signed) => {
      const absStr = Math.abs(val).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
      if (!signed) return `${absStr} ${cur}`;
      return `${val < 0 ? "-" : ""}${absStr} ${cur}`;
    };

    const payments = Array.from(paymentGroups.values())
      .map((g) => {
        const netAmount = Math.round((g.sumCredit - g.sumDebit) * 100) / 100;
        const openAmount = Math.round(g.openAmount * 100) / 100;
        const courses = Array.from(g.coursesSet);
        return {
          docNo: g.docNo,
          postedDate: g.postedDate,
          dateNum: g.dateNum,
          docType: g.docType,
          methodLabel: g.methodLabel,
          currency: g.currency,
          netAmount,
          formattedAmount: fmtAmt(Math.abs(netAmount), g.currency, false),
          isRefund: netAmount < 0,
          isUnallocatedCredit: openAmount < -0.01,
          openAmount,
          courses,
          coursesSummary: courses.length > 0 ? courses.join(" · ") : "Account Payment",
          regNumbers: Array.from(g.regSet),
          lineCount: g.lineCount,
          isCleared: Boolean(g.clearingDoc),
        };
      })
      .filter((p) => Math.abs(p.netAmount) >= 0.01)
      .sort((a, b) => (b.dateNum - a.dateNum) || String(b.docNo).localeCompare(String(a.docNo)));

    const open = Math.round(totalOpen * 100) / 100;
    const debit = Math.round(totalDebit * 100) / 100;
    const credit = Math.round(totalCredit * 100) / 100;
    const totalPaidNet = Math.round(payments.reduce((s, p) => s + p.netAmount, 0) * 100) / 100;
    const isCredit = open < -0.009;
    const isDebt = open > 0.009;
    const isSettled = !isCredit && !isDebt;
    const openItems = lineItems.filter((it) => Math.abs(it.open) >= 0.01);

    return {
      open,
      debit,
      credit,
      totalPaidNet,
      formattedTotalPaid: fmtAmt(Math.max(0, totalPaidNet), currency, false),
      currency,
      isCredit,
      isDebt,
      isSettled,
      noPostingsYet: false,
      hasTotalRow: true,
      hasMoreRows: false,
      amount: Math.abs(open),
      formatted: isSettled ? `0 ${currency}` : fmtAmt(open, currency, true),
      payments,
      openItems,
      lineItems,
      fetchedFromSap: true,
      source: "odata",
    };
  }

  async function getAccountBalanceOData(studentId, opts = {}) {
    const items = await getAccountItems(studentId, opts);
    return toAccountBalanceResult(items);
  }

  /**
   * Live benchmark & health check helper you can run in DevTools Console:
   *   await SapService.odata.runDiagnostics()
   */
  async function runDiagnostics({ academicYear = "2026" } = {}) {
    const checks = [];
    const startedAll = Date.now();

    const runOne = async (name, fn) => {
      const t0 = Date.now();
      try {
        const detail = await fn();
        checks.push({ name, ok: true, ms: Date.now() - t0, detail });
      } catch (err) {
        checks.push({ name, ok: false, ms: Date.now() - t0, error: err.message || String(err) });
      }
    };

    let sampleEventId = "";
    await runOne("All 6 Egypt Branches (PersonsEventsSet)", async () => {
      const res = await getAllEgyptClasses({ academicYear, forceRefresh: true });
      if (res.allClasses.length > 0) sampleEventId = res.allClasses[0].eventId;
      const counts = {};
      Object.entries(res.byCentreKey).forEach(([k, arr]) => {
        counts[k] = Array.isArray(arr) ? arr.length : "ERR";
      });
      return { totalClasses: res.allClasses.length, byCentre: counts };
    });

    if (sampleEventId) {
      await runOne(`Class Sessions (Events for ${sampleEventId})`, async () => {
        const evs = await getClassSchedule(sampleEventId, { forceRefresh: true });
        return { sessionCount: evs.length, first: evs[0] || null };
      });
    }

    await runOne("Academic Sessions (SessionOfOfferingSet)", async () => {
      const list = await getSessions({ forceRefresh: true });
      return { count: list.length };
    });

    return {
      ok: checks.every((c) => c.ok),
      totalMs: Date.now() - startedAll,
      checks,
    };
  }

  function clearCache() {
    classesCache.clear();
    classesInFlight.clear();
    scheduleCache.clear();
    directoryCache.clear();
    directoryInFlight.clear();
    sessionsCache = null;
  }

  Svc.odata = {
    UNIQUE_EGYPT_CENTRES,
    parseODataDate,
    parseODataTime,
    getCentreClasses,
    getAllEgyptClasses,
    branchHasCourseInOData,
    getClassSchedule,
    getSessions,
    getStudentById,
    getStudentDirectory,
    searchStudentsLocal,
    getAccountItems,
    toAccountBalanceResult,
    getAccountBalanceOData,
    runDiagnostics,
    clearCache,
  };
})(window);
