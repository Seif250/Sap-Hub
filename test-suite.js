// ============================================================================
// SAP Student Hub — Comprehensive Automated Test Suite
// Tests: FPL9 Account Balance & Payment Receipts, Level Calculation,
// Unplaced A0 Protection, Notes Detection, Consultation Slots, and Pricing.
// ============================================================================
(function (global) {
  const SAP = global.SAPClient;
  const REG = global.SAPRegClient;
  const KB = global.BCKnowledgeBase;
  const UI = global.UIKit;
  const Svc = global.SapService;

  function buildMockFpl9Html({ rows = [], totalRow = null, noItems = false, scrollTotal = 0 }) {
    if (noItems) {
      return `<div id="wnd[0]/sbar_msg" ct="MB"><span id="wnd[0]/sbar_msg-txt">No items selected</span></div>`;
    }
    const parts = [];
    // Header row R11 (exact British Council Egypt SAP FPL9 columns)
    const hdr = [
      [1, "TL"], [6, "Posted"], [17, "Year"], [22, "Ses"], [26, "Class/Course"],
      [67, "Reg.No."], [78, "Cur"], [82, "Debit"], [94, "Credit"], [106, "Open"],
      [118, "Due Date"], [129, "Fee No."], [142, "Fee Text"], [163, "DT"],
      [166, "Main"], [171, "SubT"], [176, "Document"], [187, "Clearing"],
    ];
    hdr.forEach(([col, txt]) => {
      parts.push(
        `<div ct="ALT" lsdata='{"x":0,"2":{"SID":"wnd[0]/usr/lbl[${col},11]"}}' id="M0:46:::11:${col}_l" class="lsAbapList__item">${txt}</div>`
      );
    });

    rows.forEach((r, idx) => {
      const rNum = 13 + idx;
      if (r.icon) {
        parts.push(
          `<div ct="ALI" lsdata='{"x":0,"1":{"SID":"wnd[0]/usr/lbl[1,${rNum}]"}}' id="M0:46:::${rNum}:1" title="${r.icon}" class="lsAbapList__item lsAbapList__image"></div>`
        );
      }
      const cols = [
        [6, r.posted], [17, r.year || "2026"], [22, r.ses || "101"], [26, r.course],
        [67, r.regNo], [78, r.cur || "EGP"], [82, r.debit], [94, r.credit], [106, r.open],
        [118, r.due || r.posted], [129, r.feeNo || "1001"], [142, r.feeText],
        [163, r.dt], [166, r.main], [171, r.subT], [176, r.docNo], [187, r.clearing],
      ];
      cols.forEach(([col, val]) => {
        if (val !== undefined && val !== null && String(val) !== "") {
          parts.push(
            `<div ct="ALT" lsdata='{"x":0,"2":{"SID":"wnd[0]/usr/lbl[${col},${rNum}]"}}' id="M0:46:::${rNum}:${col}_l" class="lsAbapList__item">${val}</div>`
          );
        }
      });
    });

    if (totalRow) {
      const tRow = 15 + rows.length;
      const totCols = [
        [1, totalRow.cur || "EGP"],
        [78, totalRow.cur || "EGP"],
        [82, totalRow.debit],
        [94, totalRow.credit],
        [106, totalRow.open],
      ];
      totCols.forEach(([col, val]) => {
        if (val !== undefined && val !== null) {
          parts.push(
            `<div ct="ALT" lsdata='{"x":0,"2":{"SID":"wnd[0]/usr/lbl[${col},${tRow}]"}}' id="M0:46:::${tRow}:${col}_l" class="lsAbapList__item urColorTotalIntensifiedOff">${val}</div>`
          );
        }
      });
    }

    if (scrollTotal > 0) {
      parts.push(`<div id="userarealist0-scrollV" lsdata='{"0":1,"3":19,"6":"userarealist0","8":"ROW","10":${scrollTotal}}'></div>`);
    }

    return `<table id="userarealist0" ct="AL">${parts.join("")}</table>`;
  }

  async function runAllTests(options = {}) {
    const results = [];
    const assert = (category, name, cond, detail = "") => {
      results.push({
        category,
        name,
        passed: Boolean(cond),
        detail: String(detail || ""),
      });
    };

    // =========================================================================
    // 1. SAP Number & Currency Parser Tests
    // =========================================================================
    assert("FPL9 Parser", "European positive number (24.400,00 -> 24400)", SAP.parseSapNumber("24.400,00") === 24400, `got ${SAP.parseSapNumber("24.400,00")}`);
    assert("FPL9 Parser", "European trailing negative (1.633,00- -> -1633)", SAP.parseSapNumber("1.633,00-") === -1633, `got ${SAP.parseSapNumber("1.633,00-")}`);
    assert("FPL9 Parser", "US/English decimal format (24,400.00 -> 24400)", SAP.parseSapNumber("24,400.00") === 24400, `got ${SAP.parseSapNumber("24,400.00")}`);
    assert("FPL9 Parser", "US/English negative (-1,774.50 -> -1774.5)", SAP.parseSapNumber("-1,774.50") === -1774.5, `got ${SAP.parseSapNumber("-1,774.50")}`);
    assert("FPL9 Parser", "Zero / Empty handling ('0,00' & '' -> 0)", SAP.parseSapNumber("0,00") === 0 && SAP.parseSapNumber("") === 0);

    // =========================================================================
    // 2. Account Balance & Grouped Payment Receipts (FPL9)
    // =========================================================================
    // 2a. Multi-course bundle with split discount clearing (like Momen 0061767519)
    const bundleHtml = buildMockFpl9Html({
      rows: [
        { posted: "24.11.2026", course: "October Adult Nov 26 Consultation", regNo: "1001458292", credit: "200,00", feeText: "Payment", dt: "CP", main: "9PAY", subT: "PAYM", docNo: "1400404005", clearing: "1400404005" },
        { posted: "26.11.2026", course: "OCT Beg A Sun/Mon18:15-19:45 T4", regNo: "1001464040", credit: "3.850,00", feeText: "Payment", dt: "CP", main: "9PAY", subT: "PAYM", docNo: "1300406083", clearing: "1300406083" },
        { posted: "26.11.2026", course: "OCT Beg A Sun/Mon18:15-19:45 T4", regNo: "1001464040", debit: "1.633,00", feeText: "Payment", dt: "CP", main: "9PAY", subT: "PAYM", docNo: "1300406083", clearing: "1300406083" },
        { posted: "26.11.2026", course: "OCT Beg A Sun/Mon18:15-19:45 T4", regNo: "1001464040", debit: "443,00", feeText: "Payment", dt: "CP", main: "9PAY", subT: "PAYM", docNo: "1300406083", clearing: "1300406083" },
        { posted: "26.11.2026", course: "OCT Beg B Sun-Wed18:15-19:45 T5", regNo: "1001464041", credit: "3.850,00", feeText: "Payment", dt: "CP", main: "9PAY", subT: "PAYM", docNo: "1300406083", clearing: "1300406083" },
        { posted: "26.11.2026", course: "OCT Beg B Sun-Wed18:15-19:45 T5", regNo: "1001464041", debit: "2.076,00", feeText: "Payment", dt: "CP", main: "9PAY", subT: "PAYM", docNo: "1300406083", clearing: "1300406083" },
        { icon: "Receivable paid", posted: "24.11.2026", course: "October Adult Nov 26 Consultation", regNo: "1001458292", debit: "200,00", feeText: "Course fee", dt: "F1", main: "9CST", subT: "CLAS", docNo: "200629999", clearing: "1400404005" },
      ],
      totalRow: { cur: "EGP", debit: "12.052,00", credit: "12.052,00", open: "0,00" },
    });
    const parsedBundle = SAP.parseAccountBalance(bundleHtml);
    assert(
      "FPL9 Parser",
      "Bundle payment receipt groups split clearing rows by Doc #",
      parsedBundle.payments.length === 2 && parsedBundle.payments[0].docNo === "1300406083" && parsedBundle.payments[0].netAmount === 3548,
      `payments=${JSON.stringify(parsedBundle.payments.map((p) => ({ doc: p.docNo, net: p.netAmount })))}`
    );
    assert(
      "FPL9 Parser",
      "Total Net Paid sums all grouped receipts accurately",
      parsedBundle.totalPaidNet === 3748 && parsedBundle.isSettled === true && parsedBundle.open === 0,
      `totalPaidNet=${parsedBundle.totalPaidNet}, open=${parsedBundle.open}`
    );

    // 2b. Student with Open Debt (Credit column empty on total row!)
    const debtHtml = buildMockFpl9Html({
      rows: [
        { icon: "Receivable Open, Not Due Yet", posted: "29.11.2026", course: "AGU Beg D Tue/Wed20:00-21:30 T6", regNo: "1001468298", debit: "3.850,00", open: "3.850,00", feeText: "Course fee", dt: "F1", main: "9CST", subT: "CLAS", docNo: "200633435" },
      ],
      totalRow: { cur: "EGP", debit: "3.850,00", credit: "", open: "3.850,00" },
    });
    const parsedDebt = SAP.parseAccountBalance(debtHtml);
    assert(
      "FPL9 Parser",
      "Open Debt detected accurately even when Credit column is empty",
      parsedDebt.isDebt === true && parsedDebt.open === 3850 && parsedDebt.openItems.length === 1,
      `open=${parsedDebt.open}, formatted=${parsedDebt.formatted}`
    );

    // 2c. Student with Open Credit in their favor (Debit column empty!)
    const creditHtml = buildMockFpl9Html({
      rows: [
        { icon: "Credit open", posted: "28.11.2026", course: "Payment on Account", credit: "2.500,00", open: "2.500,00-", feeText: "Payment", dt: "CS", main: "9PAY", subT: "PAYM", docNo: "1300500001" },
      ],
      totalRow: { cur: "EGP", debit: "", credit: "2.500,00", open: "2.500,00-" },
    });
    const parsedCred = SAP.parseAccountBalance(creditHtml);
    assert(
      "FPL9 Parser",
      "Open Credit (-2,500 EGP) detected with Cash (CS) payment method",
      parsedCred.isCredit === true && parsedCred.open === -2500 && parsedCred.payments[0].methodLabel === "Cash (CS)",
      `open=${parsedCred.open}, method=${parsedCred.payments[0] && parsedCred.payments[0].methodLabel}`
    );

    // 2d. Brand-new student ("No items selected")
    const noItemsBal = SAP.parseAccountBalance(buildMockFpl9Html({ noItems: true }));
    assert(
      "FPL9 Parser",
      "'No items selected' screen parsed as settled with noPostingsYet=true",
      noItemsBal.fetchedFromSap === true && noItemsBal.noPostingsYet === true && noItemsBal.isSettled === true && noItemsBal.payments.length === 0
    );

    // 2e. Truncated / off-screen total row fallback sums lineItems directly
    const noTotalRowBal = SAP.parseAccountBalance(
      buildMockFpl9Html({
        rows: [
          { icon: "Receivable Open", posted: "29.11.2026", course: "CTS BCE 20L", debit: "6.000,00", open: "1.500,00", feeText: "Course fee", dt: "F1", main: "9CST", subT: "CLAS", docNo: "2001" },
        ],
        totalRow: null,
        scrollTotal: 80,
      })
    );
    assert(
      "FPL9 Parser",
      "Off-screen total row fallback computes Open Balance from line items",
      noTotalRowBal.isDebt === true && noTotalRowBal.open === 1500 && noTotalRowBal.hasMoreRows === true,
      `open=${noTotalRowBal.open}, hasMoreRows=${noTotalRowBal.hasMoreRows}`
    );

    // =========================================================================
    // 3. Level Resolution & Unplaced A0 Protection Tests
    // =========================================================================
    // 3a. Alaa Samir (0061761149): SAP Header A0, 0 notes, 1 Completed Consultation, 0 courses -> MUST NOT BE Beg A!
    const alaaProfile = {
      studentId: "0061761149",
      fullName: "Alaa Samir",
      dob: "01.07.2003",
      outsideLevel: "A0",
      level: "No level assigned",
      levelSource: "Unplaced (No Level in SAP)",
      notesList: [],
    };
    const alaaBookings = [
      {
        courseCode: "EG CTS-ADCon",
        courseDescription: "EG City Stars Adult Consultation",
        className: "EG - CTS-AD-OCT Consultation",
        status: "Completed with Success",
        bookingDate: "",
        session: "2026 01.01.2026 31.12.2026",
      },
    ];
    const alaaDerived = UI.deriveStudent(alaaProfile, alaaBookings, []);
    assert(
      "Level Engine",
      "Unplaced Adult with A0 header & 0 notes (0061761149) stays null (NOT Beg A!)",
      alaaDerived.level === null && alaaDerived.analysis.hasCompletedPTWithoutLevel === true && alaaDerived.pt.tone === "amber",
      `level=${alaaDerived.level}, pt=${alaaDerived.pt.label}`
    );

    // 3b. Explicit Beg B in OLC Note overrides SAP Header A0 (Martina Shawky / Yasser Nabil)
    const martinaNote = SAP.detectLevelFromNotesText("Beg B");
    const martinaProfile = {
      studentId: "0061754255",
      fullName: "Martina Shawky",
      dob: "25.08.2004",
      outsideLevel: "A0",
      level: martinaNote.detectedLevel,
      detectedLevelFromNotes: martinaNote.detectedLevel,
      detectedLevelDate: "25.11.2026",
      notesList: [{ type: "OLC", title: "New note", text: "Beg B", createdOn: "25.11.2026", detectedLevel: martinaNote.detectedLevel, dateNum: 20261125 }],
    };
    const martinaDerived = UI.deriveStudent(martinaProfile, [], []);
    assert(
      "Level Engine",
      "OLC Note 'Beg B' overrides A0 header -> Beg B & PT Exempt",
      martinaDerived.level === "Beg B" && martinaDerived.pt.label === "Exempt",
      `level=${martinaDerived.level}, pt=${martinaDerived.pt.label}`
    );

    // 3c. Multi-course 60-credit bundle (Beg A..D + 20L BCE -> current Beg A, next unbooked BCE A1)
    const momenProfile = {
      studentId: "0061767519",
      fullName: "Momen Mohamed Ammar",
      dob: "17.06.2006",
      outsideLevel: "A0",
      level: "Beginner A",
      detectedLevelFromNotes: "Beginner A",
      detectedLevelDate: "24.11.2026",
      notesList: [{ type: "OLC", title: "PT", text: "Beg A", createdOn: "24.11.2026", detectedLevel: "Beginner A", dateNum: 20261124 }],
    };
    const momenBookings = [
      { courseCode: "OCT-AD Beg", courseDescription: "Beginner", className: "OCT Beg D Sun/Mon 6:15 PM - 7:45 PM T7", status: "Booked", bookingDate: "26.11.2026" },
      { courseCode: "OCT-AD Beg", courseDescription: "Beginner", className: "OCT Beg A Sun/Mon 6:15 PM - 7:45 PM T4", status: "Booked", bookingDate: "26.11.2026" },
      { courseCode: "OCT-AD Beg", courseDescription: "Beginner", className: "OCT Beg C Sun/Mon 8:00 PM - 9:30 PM T6", status: "Booked", bookingDate: "26.11.2026" },
      { courseCode: "OCT-AD Beg", courseDescription: "Beginner", className: "OCT Beg B Sun-Wed 6:15 PM - 7:45 PM T5 Ram", status: "Booked", bookingDate: "26.11.2026" },
      { courseCode: "OCT-BCE", courseDescription: "British Council English", className: "OCT BCE 10L 2M Jun 27", status: "Booked", bookingDate: "26.11.2026" },
      { courseCode: "OCT-BCE", courseDescription: "British Council English", className: "OCT BCE 10L 2M Aug 27", status: "Booked", bookingDate: "26.11.2026" },
    ];
    const momenDerived = UI.deriveStudent(momenProfile, momenBookings, []);
    assert(
      "Level Engine",
      "60-credit Beginner+BCE bundle sorts T4->T7 chronologically & recommends BCE A1 next",
      momenDerived.level === "Beg A" &&
        momenDerived.recommendedBookingLevel === "BCE A1" &&
        momenDerived.progression.activeLevelsSummary === "Beg A → Beg B → Beg C → Beg D" &&
        momenDerived.progression.totalActiveBceCredits === 20,
      `level=${momenDerived.level}, next=${momenDerived.recommendedBookingLevel}, chain=${momenDerived.progression && momenDerived.progression.activeLevelsSummary}`
    );

    // 3d. Note Level Detector edge cases
    assert("Notes Detector", "Progression arrow ('Completed Beg A -> move to Beg B') -> Beginner B", SAP.detectLevelFromNotesText("Completed Beg A -> move to Beg B").detectedLevel === "Beginner B");
    assert("Notes Detector", "Standalone CEFR ('B2') -> B2", SAP.detectLevelFromNotesText("B2").detectedLevel === "B2");
    assert("Notes Detector", "YL shorthand ('UP +4') -> Primary Plus 4", SAP.detectLevelFromNotesText("UP +4").detectedLevel === "Primary Plus 4");
    assert("Notes Detector", "Failed PT ('No Level') -> isNoLevel=true", SAP.detectLevelFromNotesText("No Level").isNoLevel === true);

    // 3e. Early Years (Age 5 -> Early Years 3 Owls, PT Exempt)
    const eyYear = new Date().getFullYear() - 5;
    const eyDerived = UI.deriveStudent({ studentId: "0061763423", fullName: "Kayan", dob: `07.05.${eyYear}`, level: "No level assigned" }, [], []);
    assert(
      "Level Engine",
      "Early Years (5y) auto-placed in Owls & PT Exempt",
      eyDerived.isEarlyYears === true && /Owls/i.test(eyDerived.level || "") && eyDerived.pt.label === "Exempt",
      `level=${eyDerived.level}, pt=${eyDerived.pt.label}`
    );

    // =========================================================================
    // 4. Pricing & Installments Engine Tests
    // =========================================================================
    const adultQuote = KB.calculateSingleStudentQuote({
      dob: "01.01.2000",
      programType: "adult",
      adultCourseId: "bce",
      adultCredits: 40,
      registrationType: "re-reg",
      includePlacementTest: false,
    });
    assert(
      "Pricing Engine",
      "Adult 40-Credit BCE with 10% Re-reg discount & installment eligibility",
      adultQuote.discountAmount > 0 && adultQuote.installmentEligible === true && adultQuote.totalCash === adultQuote.baseTuition - adultQuote.discountAmount,
      `base=${adultQuote.baseTuition}, disc=${adultQuote.discountAmount}, net=${adultQuote.totalCash}`
    );

    // =========================================================================
    // 4b. Smart 24h Auto-Cancelled Reservation Rebook Engine Tests
    // =========================================================================
    const mockNow = new Date(2026, 11, 1, 15, 0, 0); // 01.12.2026
    // Case A: Cancelled class followed by attended/booked course -> MUST NOT be rebookable!
    const supersededRes = SAP.findRecentCancelledBookings(
      [
        { courseCode: "AGU-AD Beg", courseDescription: "Beginner", className: "AGU Beg B Sun/Mon 6:00 PM T4", session: "2026 13.09.2026 12.08.2027", status: "Booked", bookingDate: "28.11.2026", bookingTime: "14:00:00" },
        { courseCode: "AGU-AD Beg", courseDescription: "Beginner", className: "AGU Beg A Sun/Mon 6:00 PM T3", session: "2026 13.09.2026 12.08.2027", status: "Booking Cancelled", bookingDate: "20.11.2026", bookingTime: "12:00:00" },
      ],
      "0099990001",
      mockNow
    );
    assert(
      "Rebook Engine",
      "Cancelled class followed by attended/booked course is NEVER rebookable",
      supersededRes.count === 0,
      `count=${supersededRes.count}`
    );

    // Case B: Multi-term 2-term reservation expired after 24h + older cancelled attempts -> ONLY those exact 2 terms returned!
    const multiTermRes = SAP.findRecentCancelledBookings(
      [
        { courseCode: "CTS-PP2", courseDescription: "Primary Plus 2", className: "CTS PriPlus2 Fri 10:00 AM T3", session: "2026 13.09.2026 12.08.2027", status: "Booking Cancelled", bookingDate: "30.11.2026", bookingTime: "16:22:10" },
        { courseCode: "CTS-PP2", courseDescription: "Primary Plus 2", className: "CTS PriPlus2 Fri 10:00 AM T2", session: "2026 13.09.2026 12.08.2027", status: "Booking Cancelled", bookingDate: "30.11.2026", bookingTime: "16:22:05" },
        { courseCode: "CTS-PP2", courseDescription: "Primary Plus 2", className: "CTS PriPlus2 Sat 02:00 PM T2", session: "2026 13.09.2026 12.08.2027", status: "Booking Cancelled", bookingDate: "30.11.2026", bookingTime: "10:05:00" },
        { courseCode: "CTS-PP1", courseDescription: "Primary Plus 1", className: "CTS PriPlus1 Fri 10:00 AM T1", session: "2025 01.09.2025 01.08.2026", status: "Booking Cancelled", bookingDate: "15.09.2025", bookingTime: "11:00:00" },
      ],
      "0099990002",
      mockNow
    );
    assert(
      "Rebook Engine",
      "Multi-term (2 terms) 24h auto-cancel picks ONLY the latest 2-term batch (excludes earlier tries & old history)",
      multiTermRes.count === 2 &&
        multiTermRes.latestBatch.every((b) => /Fri 10:00 AM T[23]/.test(b.className)),
      `count=${multiTermRes.count}, classes=${multiTermRes.latestBatch.map((x) => x.className).join(" | ")}`
    );

    // Case C: Exact Agent Reservation Memory (`recordAgentReservationBatch`) picks ONLY the 3 terms booked by the advisor!
    SAP.recordAgentReservationBatch(
      "0099990003",
      [
        { className: "HEL Beg B Tue/Wed 6:00 PM T4", _courseCode: "HEL-AD Beg", startDate: "10.01.2027", endDate: "10.02.2027" },
        { className: "HEL Beg C Tue/Wed 6:00 PM T5", _courseCode: "HEL-AD Beg", startDate: "15.02.2027", endDate: "15.03.2027" },
        { className: "HEL Beg D Tue/Wed 6:00 PM T6", _courseCode: "HEL-AD Beg", startDate: "20.03.2027", endDate: "20.04.2027" },
      ],
      mockNow.getTime() - 25 * 60 * 60 * 1000
    );
    const agentMemRes = SAP.findRecentCancelledBookings(
      [
        { courseCode: "HEL-AD Beg", className: "HEL Beg B Tue/Wed 6:00 PM T4", session: "2026 13.09.2026 12.08.2027", status: "Booking Cancelled", bookingDate: "30.11.2026" },
        { courseCode: "HEL-AD Beg", className: "HEL Beg C Tue/Wed 6:00 PM T5", session: "2026 13.09.2026 12.08.2027", status: "Booking Cancelled", bookingDate: "30.11.2026" },
        { courseCode: "HEL-AD Beg", className: "HEL Beg D Tue/Wed 6:00 PM T6", session: "2026 13.09.2026 12.08.2027", status: "Booking Cancelled", bookingDate: "30.11.2026" },
        { courseCode: "HEL-AD Beg", className: "HEL Beg A Sun/Mon 8:00 PM T4", session: "2026 13.09.2026 12.08.2027", status: "Booking Cancelled", bookingDate: "30.11.2026" },
      ],
      "0099990003",
      mockNow
    );
    assert(
      "Rebook Engine",
      "Agent reservation tracker restores ONLY the exact 3 terms booked by advisor",
      agentMemRes.matchedAgentRecord === true && agentMemRes.count === 3 && !agentMemRes.latestBatch.some((b) => /Beg A/.test(b.className)),
      `matchedAgent=${agentMemRes.matchedAgentRecord}, count=${agentMemRes.count}`
    );

    // =========================================================================
    // 5. Registration Details & Booking History Parser Tests (v9.0)
    // =========================================================================
    const paddedCells = " ".repeat(12600);
    const mockBhXml = `<table><tbody>
      <tr id="WD0A30-mrss-cont-none-Row-0">
        <td data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.SM_SHORT_FPM_CE.1"}}}'>AGU-BCE</td>
        <td data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.SMSTATUST_FPM_CE.1"}}}'>Prebooked</td>
        <td data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.BOOKDATE_FPM_CE.1"}}}'>03.12.2026</td>
        <td data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.BOOKTIME_FPM_CE.1"}}}'>17:03:50</td>
      </tr>
      <tr id="WD0A30-mrss-cont-none-Row-1">
        <td><a id="WD0A7D" ct="LN" data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.SM_SHORT_FPM_CE.2"}}}'>EG AD OLCons</a></td>
        <td data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.E_STEXT_FPM_CE.2"}}}'>EG Adult Online/Phone Consultation Dec26</td>
        <td><!-- ${paddedCells} --></td>
        <td data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.ORIGIN_FPM_CE.2"}}}'>Webshop</td>
        <td data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.SMSTATUST_FPM_CE.2"}}}'>Completed with Success</td>
        <td data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.BOOKDATE_FPM_CE.2"}}}'>02.12.2026</td>
        <td data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010042:LIST_VIEW.BOOKTIME_FPM_CE.2"}}}'>11:00:11</td>
      </tr>
    </tbody></table>`;
    const parsedBh = SAP.parseBookingHistoryScreen(null, mockBhXml);
    const lastBh = parsedBh.bookings && parsedBh.bookings[1];
    assert(
      "Reg Details Parser",
      "parseBookingHistoryScreen preserves bookingDate/bookingTime on >12KB last row",
      Boolean(lastBh && lastBh.bookingDate === "02.12.2026" && lastBh.bookingTime === "11:00:11" && lastBh.linkId === "WD0A7D"),
      lastBh ? `date=${lastBh.bookingDate}, time=${lastBh.bookingTime}, link=${lastBh.linkId}` : "missing last row"
    );

    const mockRegHtml = `
      <div>
        <div id="WD16-title">Registration:0061773693,mostafa ahmed,mohamed,A2</div>
        <div id="WD40" ct="P" lsdata='{"8":"Header data"}' class="lsPanelStack--panel"></div>
        <div id="WD4B" ct="P" lsdata='{"8":"Registrations"}' class="lsPanelStack--panel lsPanelStack--panel-selected"></div>
        <table id="WD5F" ct="STCS" data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB_ATS.ID_00010018:LIST_VIEW.DYNAMIC_TABLE"}}}' crc="1"><tbody></tbody></table>
        <table><tbody>
          <tr>
            <td><label for="WD018E">Payable Amount</label></td>
            <td><span id="WD018E" ct="TV">200,00<span class="lsTextView--pseudoHidden" id="WD018E-ariadescription">Amount</span></span></td>
            <td><span id="WD0190" ct="TV">EGP<span class="lsTextView--pseudoHidden" id="WD0190-ariadescription">Crcy</span></span></td>
          </tr>
          <tr>
            <td><label for="WD01E5"><span class="urAccessKey">D</span>ate</label></td>
            <td><input id="WD01E5" value=" 02.12.2026 " /></td>
            <td><label for="WD0201"><span class="urAccessKey">T</span>ime slot</label></td>
            <td><input id="WD0201" value=" 14:30:00  - 15:00:00" /></td>
            <td><label for="WD020F"><span class="urAccessKey">A</span>ttendance Status</label></td>
            <td><input id="WD020F" value="Attended" /></td>
          </tr>
          <tr>
            <td><label for="WD0236">Course</label></td>
            <td><span id="WD0236" ct="TV">EG AD OLCons<span class="lsTextView--pseudoHidden" id="WD0236-ariadescription">Object abbr.</span></span></td>
            <td><label for="WD025C">Class</label></td>
            <td><span id="WD025C" ct="TV">EG Adult Online/Phone Consultation Dec26<span class="lsTextView--pseudoHidden" id="WD025C-ariadescription">Class</span></span></td>
            <td><label for="WD0260">Begin</label></td>
            <td><span id="WD0260" ct="TV">01.12.2026<span class="lsTextView--pseudoHidden" id="WD0260-ariadescription">Start Date</span></span></td>
            <td><label for="WD0264">End</label></td>
            <td><span id="WD0264" ct="TV">31.12.2026<span class="lsTextView--pseudoHidden" id="WD0264-ariadescription">End Date</span></span></td>
          </tr>
          <tr>
            <td><label for="WD0292">Changed</label></td>
            <td><span id="WD0292" ct="TV">MABDELMALAK<span class="lsTextView--pseudoHidden" id="WD0292-ariadescription">User Name</span></span></td>
            <td><span id="WD0294" ct="TV">02.12.2026<span class="lsTextView--pseudoHidden" id="WD0294-ariadescription">Date in Format YYYYMMDD</span></span></td>
            <td><span id="WD0296" ct="TV">12:38:12</span></td>
          </tr>
          <tr>
            <td><label for="WD029B">Created</label></td>
            <td><span id="WD029B" ct="TV">T_SRT_CO<span class="lsTextView--pseudoHidden" id="WD029B-ariadescription">User Name</span></span></td>
            <td><span id="WD029D" ct="TV">02.12.2026<span class="lsTextView--pseudoHidden" id="WD029D-ariadescription">Date in Format YYYYMMDD</span></span></td>
            <td><span id="WD029F" ct="TV">11:00:12</span></td>
          </tr>
        </tbody></table>
      </div>`;
    const parsedCtl = SAP.parseRegistrationControls(mockRegHtml, true);
    assert(
      "Reg Details Parser",
      "parseRegistrationControls detects regListTableId & active Registrations tab with decoded WebAssistant data-hint",
      parsedCtl.regListTableId === "WD5F" && parsedCtl.activePanelTitle === "Registrations",
      `regListTableId=${parsedCtl.regListTableId}, activePanelTitle=${parsedCtl.activePanelTitle}`
    );

    const parsedDet = SAP.parseRegistrationDetailsPanel(mockRegHtml);
    assert(
      "Reg Details Parser",
      "parseRegistrationDetailsPanel strips pseudoHidden spans & extracts Consultation slot, Created/Changed & Fees",
      parsedDet.headerLevel === "A2" &&
        parsedDet.placementTest.date === "02.12.2026" &&
        parsedDet.placementTest.timeSlot === "14:30:00 - 15:00:00" &&
        parsedDet.placementTest.attendanceStatus === "Attended" &&
        parsedDet.courseDetails.className === "EG Adult Online/Phone Consultation Dec26" &&
        parsedDet.courseDetails.begin === "02.12.2026" &&
        parsedDet.changeData.created.user === "T_SRT_CO" &&
        parsedDet.changeData.created.date === "02.12.2026" &&
        parsedDet.changeData.created.time === "11:00:12" &&
        parsedDet.changeData.changed.user === "MABDELMALAK" &&
        parsedDet.changeData.changed.date === "02.12.2026" &&
        parsedDet.changeData.changed.time === "12:38:12" &&
        parsedDet.itemTotal.payableAmount === "200,00" &&
        parsedDet.itemTotal.currency === "EGP",
      `created=${JSON.stringify(parsedDet.changeData.created)}, pt=${JSON.stringify(parsedDet.placementTest)}, cur=${parsedDet.itemTotal.currency}`
    );

    // =========================================================================
    // 6. Optional Live SAP FPL9 Smoke Test (when options.live === true)
    // =========================================================================
    if (options.live && Svc && Svc.fetchStudentAccountBalance) {
      const liveIds = options.liveIds || ["0061330599", "0061767519", "0061766514", "0061761149"];
      for (const sId of liveIds) {
        try {
          const liveBal = await Svc.fetchStudentAccountBalance(sId, null, true);
          assert(
            "Live SAP FPL9",
            `Student ${sId} live FPL9 balance & payments fetched`,
            Boolean(liveBal && liveBal.fetchedFromSap),
            liveBal
              ? `Balance=${liveBal.formatted}, Payments=${liveBal.payments.length}, NetPaid=${liveBal.formattedTotalPaid}, Rows=${liveBal.lineItems.length}`
              : "Returned null (check SAP cookie)"
          );
        } catch (err) {
          assert("Live SAP FPL9", `Student ${sId} live FPL9 fetch`, false, err.message || String(err));
        }
      }
    }

    const passedCount = results.filter((r) => r.passed).length;
    const failedCount = results.length - passedCount;
    return {
      ok: failedCount === 0,
      total: results.length,
      passed: passedCount,
      failed: failedCount,
      timestamp: new Date().toISOString(),
      results,
    };
  }

  global.SapHubTests = {
    runAllTests,
    buildMockFpl9Html,
  };
})(window);
