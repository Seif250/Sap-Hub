/**
 * British Council SAP OData Fast API Client
 * Reverse-engineered from prd-sap.sms.britishcouncil.org (HAR run_id: 84883d0ed688)
 *
 * Works in Node.js 18+ (native fetch) and can be adapted to browser/SAP-Hub proxy
 * by passing a custom `fetcher(url, init)` option.
 *
 * Authentication:
 *   Pass fresh SAP session cookies via `new SapODataClient({ cookie })`,
 *   or set `process.env.SAP_COOKIE`, or load from `server/runtime/active_cookie.txt`.
 *   NEVER hardcode session cookies in source files.
 */

const SAP_ORIGIN = "https://prd-sap.sms.britishcouncil.org";

const TEACHING_CENTRES = Object.freeze({
  AGU: { key: "05001351", code: "AGU", name: "Agouza Teaching Centre" },
  CTS: { key: "05001353", code: "CTS", name: "CityStars Teaching Centre" },
  OCT: { key: "05001355", code: "OCT", name: "6th of October Teaching Centre" },
  HEL: { key: "05001352", code: "HEL", name: "Heliopolis Teaching Centre" },
  AIS: { key: "05001677", code: "AIS", name: "Aspire School New Cairo" },
  ALX: { key: "05001354", code: "ALX", name: "Alexandria Teaching Centre" },
});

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

/**
 * Parse SAP OData V2 date strings like "/Date(1768435200000)/" into ISO YYYY-MM-DD.
 * @param {string|null|undefined} raw
 * @returns {string|null}
 */
function parseSapODataDate(raw) {
  if (!raw) return null;
  const m = String(raw).match(/\/Date\((-?\d+)(?:[+-]\d+)?\)\//);
  if (!m) return String(raw);
  const d = new Date(Number(m[1]));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * Parse SAP OData V2 Edm.Time strings like "PT09H00M00S" into "09:00".
 * @param {string|null|undefined} raw
 * @returns {string|null}
 */
function parseSapODataTime(raw) {
  if (!raw) return null;
  const m = String(raw).match(/^PT(\d+)H(\d+)M(?:(\d+)S)?$/i);
  if (!m) return String(raw);
  return `${m[1].padStart(2, "0")}:${m[2].padStart(2, "0")}`;
}

function escapeODataLiteral(val) {
  return String(val ?? "").replace(/'/g, "''");
}

class SapODataClient {
  /**
   * @param {object} options
   * @param {string} [options.cookie] Raw Cookie header value for prd-sap.sms.britishcouncil.org
   * @param {string} [options.origin] SAP origin URL
   * @param {Function} [options.fetcher] Custom fetch implementation (defaults to globalThis.fetch)
   */
  constructor({ cookie = "", origin = SAP_ORIGIN, fetcher = globalThis.fetch } = {}) {
    this.cookie = cookie || "";
    this.origin = origin.replace(/\/+$/, "");
    this.fetcher = fetcher;
  }

  /**
   * Perform an authenticated OData GET request and return parsed JSON.
   * @param {string} path Relative path starting with /sap/opu/odata/...
   */
  async getJson(path) {
    const url = path.startsWith("http") ? path : `${this.origin}${path}`;
    const headers = {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    };
    if (this.cookie) {
      headers.Cookie = this.cookie;
    }

    const res = await this.fetcher(url, {
      method: "GET",
      headers,
      redirect: "manual",
    });

    if (res.status >= 300 && res.status < 400) {
      throw new Error(`SAP session expired or redirected (HTTP ${res.status}). Refresh your SAP cookie.`);
    }

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`SAP OData HTTP ${res.status} on ${path}: ${text.slice(0, 240)}`);
    }

    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!ct.includes("json")) {
      throw new Error(`Expected JSON from ${path} but received ${ct || "unknown"} (session may have expired).`);
    }

    return JSON.parse(text);
  }

  /**
   * Fetch all academic sessions/periods (~380ms).
   */
  async getSessions() {
    const data = await this.getJson(
      "/sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/SessionOfOfferingSet?$format=json"
    );
    return (data?.d?.results || []).map((row) => ({
      academicYear: row.AcademicYear,
      academicPeriod: row.AcademicPeriod,
      label: row.AcademicPeriodT,
      startDate: parseSapODataDate(row.Begda),
      endDate: parseSapODataDate(row.Endda),
    }));
  }

  /**
   * Fetch all classes for a Teaching Centre and Academic Year in ~350-450ms (ZERO Web Dynpro / ZERO EZ_COURSE_REG lock).
   * @param {object} params
   * @param {string} params.centreKey SAP Teaching Centre OObjid (e.g. "05001351" or code "AGU")
   * @param {string} [params.academicYear="2026"] 4-digit year
   * @param {string} [params.courseCode] Optional client-side filter on SmShort (e.g. "AGU-BCE")
   */
  async getCentreClasses({ centreKey, academicYear = "2026", courseCode = "" }) {
    const resolvedKey = TEACHING_CENTRES[String(centreKey).toUpperCase()]?.key || String(centreKey);
    const filter = `OObjid eq '${escapeODataLiteral(resolvedKey)}' and AcademicYear eq '${escapeODataLiteral(academicYear)}'`;
    const path = `/sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/PersonsEventsSet?$filter=${encodeURIComponent(filter)}&$format=json`;
    const data = await this.getJson(path);

    let classes = (data?.d?.results || []).map((row) => ({
      eventId: row.EOtjid,
      centreKey: row.OObjid,
      centreShort: row.OShort,
      academicYear: row.AcademicYear,
      academicPeriod: row.AcademicPeriod,
      courseCode: row.SmShort,
      courseName: row.SmStext,
      classCode: row.EShort,
      classTitle: row.EStext,
      groupSize: row.Groupsize,
      teacherName: row.PFullname,
      nextSessionDate: parseSapODataDate(row.NextAppointmentDate),
    }));

    if (courseCode) {
      const needle = courseCode.trim().toLowerCase();
      classes = classes.filter((c) => (c.courseCode || "").toLowerCase() === needle);
    }

    return classes;
  }

  /**
   * Fetch all classes across all 6 Egypt Teaching Centres in parallel (~500ms total).
   * @param {string} [academicYear="2026"]
   */
  async getAllEgyptClasses(academicYear = "2026") {
    const entries = Object.values(TEACHING_CENTRES);
    const lists = await Promise.all(
      entries.map((c) => this.getCentreClasses({ centreKey: c.key, academicYear }))
    );
    return lists.flat();
  }

  /**
   * Fetch individual session dates & start/end times for a specific class (~300ms).
   * @param {string} eventId EOtjid (e.g. "50050409")
   */
  async getClassSchedule(eventId) {
    const eid = escapeODataLiteral(eventId);
    const data = await this.getJson(
      `/sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/PersonsEventsSet('${encodeURIComponent(eid)}')/Events?$format=json`
    );
    return (data?.d?.results || []).map((row) => ({
      eventId: row.EOtjid,
      date: parseSapODataDate(row.StartDate),
      startTime: parseSapODataTime(row.StartTime),
      endTime: parseSapODataTime(row.EndTime),
      completed: Boolean(row.Completed),
      futureDate: Boolean(row.FutureDate),
      description: row.Description || "",
    }));
  }

  /**
   * Direct key lookup for a single student by 10-digit StudentNumber (~280ms).
   * @param {string} studentNumber 8-10 digit student ID
   */
  async getStudentById(studentNumber) {
    const padded = String(studentNumber).replace(/\D/g, "").padStart(10, "0");
    const path = `/sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/StudentSet(AcademicYear='0000',AcademicPeriod='000',StudentNumber='${padded}')?$format=json`;
    const data = await this.getJson(path);
    const row = data?.d;
    if (!row) return null;
    return {
      studentNumber: row.StudentNumber,
      objectId: row.StOtjid,
      firstName: row.FirstName,
      lastName: row.LastName,
      fullName: row.FullName,
      nickname: row.Nickname,
      matchcode: row.FullMatchcodeName,
    };
  }

  /**
   * Fetch the full student directory for an academic year (~3.4s for ~28k students).
   * Ideal to pre-load once in memory for instant 0ms client-side name/ID autocomplete.
   * @param {string} [academicYear="2026"]
   */
  async getStudentDirectory(academicYear = "2026") {
    const filter = `AcademicYear eq '${escapeODataLiteral(academicYear)}'`;
    const data = await this.getJson(
      `/sap/opu/odata/sap/Z_ATTENDENCE_TRACKING_SRV/StudentSet?$filter=${encodeURIComponent(filter)}&$format=json`
    );
    return (data?.d?.results || []).map((row) => ({
      studentNumber: row.StudentNumber,
      objectId: row.StOtjid,
      firstName: row.FirstName,
      lastName: row.LastName,
      fullName: row.FullName,
      nickname: row.Nickname,
      matchcode: row.FullMatchcodeName,
    }));
  }

  /**
   * Fast JSON replacement for WebGUI FPL9 account line items (~1.5-2s vs 8-12s WebGUI scraping).
   * Note: BusinessPartner in this CDS view is typically unpadded (no leading zeros, e.g. 8 digits).
   * @param {string} businessPartnerId Student/BP ID
   * @param {object} [options]
   * @param {string} [options.dateFunction="TODAY"]
   * @param {boolean} [options.openOnly=false]
   */
  async getAccountItems(businessPartnerId, { dateFunction = "TODAY", openOnly = false } = {}) {
    const cleanBp = String(businessPartnerId).replace(/^0+/, "").trim();
    const filterParts = [`BusinessPartner eq '${escapeODataLiteral(cleanBp)}'`];
    if (openOnly) {
      filterParts.push(`IsItemOpen eq 'Y'`);
    }
    const path =
      `/sap/opu/odata/sap/ZCM_C_CADOCUMENTBPITEMKPI2_CDS/` +
      `ZCM_C_CADOCUMENTBPITEMKPI2(P_DateFunction='${escapeODataLiteral(dateFunction)}')/Results` +
      `?$filter=${encodeURIComponent(filterParts.join(" and "))}` +
      `&$select=${encodeURIComponent(FPL9_SELECT_FIELDS)}` +
      `&$format=json`;

    const data = await this.getJson(path);
    return (data?.d?.results || []).map((row) => ({
      businessPartner: row.BusinessPartner,
      contractAccount: row.ContractAccount,
      contract: row.CAContract,
      documentNumber: row.CADocumentNumber,
      itemNumber: row.CABPItemNumber,
      itemText: row.CABPItemText,
      documentType: row.CADocumentType,
      amount: Number(row.CAAmountInTransactionCurrency || 0),
      currency: row.TransactionCurrency,
      localAmount: Number(row.CAAmountInLocalCurrency || 0),
      localCurrency: row.CompanyCodeCurrency,
      isOpen: row.IsItemOpen === "Y" || row.IsItemOpen === "X" || row.IsItemOpen === true,
      clearingStatus: row.CAClearingStatus,
      clearingDate: parseSapODataDate(row.CAClearingDate),
      clearingDocument: row.CAClearingDocumentNumber,
      clearingReason: row.CAClearingReason,
      dueDate: parseSapODataDate(row.DueDate || row.CANetDueDate),
      documentDate: parseSapODataDate(row.DocumentDate || row.CAPostingDate),
      paymentMethod: row.CAPaymentMethod,
      courseCode: row.CourseShortName,
      courseName: row.CourseName,
      academicSession: row.AcadSessionText,
      centreKey: row.OObjid,
    }));
  }
}

module.exports = {
  SAP_ORIGIN,
  TEACHING_CENTRES,
  SapODataClient,
  parseSapODataDate,
  parseSapODataTime,
};
