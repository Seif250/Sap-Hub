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
    // 5c. Waitlist Exclusion & B1/B2 8-Term Progression (v9.3)
    // =========================================================================
    const wlRow = {
      course: "OCT-USB1.1",
      courseDescription: "Upper Secondary Plus B1.1",
      classShort: "OCT USecPlus B1.1 Sat13:00-15:00 T1",
      session: "2026 YL Term 1 10.09.2026 07.11.2026",
      bookingType: "Waiting list registration",
      status: "Booked",
      begin: "12.09.2026",
      end: "07.11.2026",
    };
    const regRow = {
      course: "OCT-USB1.1",
      courseDescription: "Upper Secondary Plus B1.1",
      classShort: "OCT USecPlus B1.1 Sat12:00-14:00 T2",
      session: "2026 YL Term 2 12.11.2026 23.01.2027",
      bookingType: "Regular booking",
      status: "Booked",
      begin: "14.11.2026",
      end: "23.01.2027",
    };
    assert(
      "Waitlist Detection",
      "UIKit/KB/SAP treat 'Waiting list registration' (even with status='Booked') as waitlist and NOT booked",
      Boolean(
        global.UIKit &&
          global.UIKit.isWaitlistBooking(wlRow) &&
          !global.UIKit.isWaitlistBooking(regRow) &&
          global.UIKit.bookingStatusTone("Booked", "Waiting list registration") === "purple" &&
          KB.isWaitlistBooking(wlRow) &&
          !KB.isWaitlistBooking(regRow) &&
          SAP &&
          SAP.isWaitlistBooking(wlRow) &&
          !SAP.isBookedBooking(wlRow) &&
          SAP.isBookedBooking(regRow)
      ),
      `uikitWl=${global.UIKit && global.UIKit.isWaitlistBooking(wlRow)}, sapBooked=${SAP && SAP.isBookedBooking(wlRow)}`
    );

    // Exact replica of student 0061320021 (DOB 20.10.2009):
    // 11 course rows: 4 Waitlist + 2 Cancelled + 3 effective B1.1 (T1, T2, T3) + 2 effective B1.2 (T2, T3) => 5/8 B1 terms (NOT ready for B2)
    const student0061320021Bookings = [
      { course: "OCT-USB1.1", courseDescription: "Upper Secondary Plus B1.1", classShort: "OCT USecPlus B1.1 Fri 09:30-11:30 T3", session: "2026 YL Term 3", bookingType: "Regular booking", status: "Booked", begin: "29.01.2027", end: "09.04.2027", bookingDate: "07.12.2026" },
      { course: "OCT-USB2.1", courseDescription: "Upper Secondary Plus B2.1", classShort: "OCT USecPlus B2.1 Fri 13:00-15:00 T3", session: "2026 YL Term 3", bookingType: "Regular booking", status: "Booking Cancelled", begin: "29.01.2027", end: "09.04.2027", bookingDate: "03.12.2026" },
      { course: "OCT-USB1.1", courseDescription: "Upper Secondary Plus B1.1", classShort: "OCT USecPlus B1.1 Fri10:30-12:30 T1", session: "2026 YL Term 1", bookingType: "Waiting list registration", status: "Booked", begin: "11.09.2026", end: "06.11.2026", bookingDate: "02.09.2026" },
      { course: "OCT-USB1.1", courseDescription: "Upper Secondary Plus B1.1", classShort: "OCT USecPlus B1.1 Sat13:00-15:00 T1", session: "2026 YL Term 1", bookingType: "Waiting list registration", status: "Booked", begin: "12.09.2026", end: "07.11.2026", bookingDate: "02.09.2026" },
      { course: "CTS-USB1.1", courseDescription: "Upper Secondary Plus B1.1", classShort: "CTS USecPlus B1.1 Sat15:30-17:30 T1", session: "2026 YL Term 1", bookingType: "Regular booking", status: "Booked", begin: "12.09.2026", end: "07.11.2026", bookingDate: "02.09.2026" },
      { course: "OCT-USB1.1", courseDescription: "Upper Secondary Plus B1.1", classShort: "OCT USecPlus B1.1 Sat12:00-14:00 T2", session: "2026 YL Term 2", bookingType: "Regular booking", status: "Booked", begin: "14.11.2026", end: "23.01.2027", bookingDate: "02.09.2026" },
      { course: "OCT-USB1", courseDescription: "Upper Secondary Plus B1.2", classShort: "OCT Upp Sec Plus B1.2 Fri 16:30-18:30 T4", session: "2025 YL Term 4", bookingType: "Waiting list registration", status: "Booked", begin: "17.04.2026", end: "27.06.2026", bookingDate: "17.03.2026" },
      { course: "OCT-USB1.2", courseDescription: "Upper Secondary Plus B1.2", classShort: "OCT Upp Sec Plus B1.2 Sat 13:00-15:00 T4", session: "2025 YL Term 4", bookingType: "Waiting list registration", status: "Booked", begin: "18.04.2026", end: "27.06.2026", bookingDate: "17.03.2026" },
      { course: "OCT-USB1.2", courseDescription: "Upper Secondary Plus B1.2", classShort: "OCT Upp Sec Plus B1.2 Sat 12:00-14:00 T3", session: "2025 YL Term 3", bookingType: "Regular booking", status: "Booked", begin: "07.02.2026", end: "04.04.2026", bookingDate: "17.01.2026" },
      { course: "OCT-USB1.2", courseDescription: "Upper Secondary Plus B1.2", classShort: "OCT Upp Sec Plus B1.2 Sat 12:00-14:00 T3", session: "2025 YL Term 3", bookingType: "Reservation", status: "Prebooking Cancelled", begin: "07.02.2026", end: "04.04.2026", bookingDate: "14.01.2026" },
      { course: "OCT-USB1.2", courseDescription: "Upper Secondary Plus B1.2", classShort: "OCT Upp Sec Plus B1.2 Sat 12:00-14:00 T2", session: "2025 YL Term 2", bookingType: "Regular booking", status: "Booked", begin: "15.11.2025", end: "24.01.2026", bookingDate: "19.08.2025" },
      { course: "EG OCT-YLCons", courseDescription: "EG 6th of Oct Young Learners Consultation", classShort: "EG 6th of Oct YL Consultation Aug'25", session: "2025 Permanent offer", bookingType: "Regular booking", status: "Completed with Success", begin: "11.08.2025", end: "11.08.2025", bookingDate: "11.08.2025" },
    ];
    const faridaAnalysis = KB.analyzeSapStudentAndHistory({
      student: { dob: "20.10.2009", level: "B1.1", age: 17 },
      bookings: student0061320021Bookings,
      notes: [],
    });
    const fp = faridaAnalysis.progression;
    assert(
      "0061320021 B1 8-Term + Waitlist Exclusion",
      "0061320021 replica excludes 4 waitlist rows => 5/8 B1 terms (B1.1: 3/4, B1.2: 2/4), not ready for B2",
      Boolean(
        fp &&
          faridaAnalysis.waitlistExcludedCount === 4 &&
          fp.requiredTerms === 8 &&
          fp.totalEffectiveBooked === 5 &&
          fp.isUpgradeReadyNow === false &&
          fp.dualBandSummary &&
          fp.dualBandSummary.part1.countBooked === 3 &&
          fp.dualBandSummary.part2.countBooked === 2 &&
          fp.recommendedBookingLevel === "Upper Secondary Plus B1.1"
      ),
      fp
        ? `wlExcl=${faridaAnalysis.waitlistExcludedCount}, total=${fp.totalEffectiveBooked}/${fp.requiredTerms}, p1=${fp.dualBandSummary && fp.dualBandSummary.part1.countBooked}, p2=${fp.dualBandSummary && fp.dualBandSummary.part2.countBooked}, ready=${fp.isUpgradeReadyNow}, rec=${fp.recommendedBookingLevel}`
        : "no progression"
    );

    // Regression test for student 0060862530 (Primary Plus 1: T2 & T3 booked in 2025/2026, two T4 "Waiting list registration" rows, T1 booked in 2026/2027)
    const meralAnalysis = KB.analyzeSapStudentAndHistory({
      student: { dob: "11.11.2016", level: "Primary Plus 1" },
      bookings: [
        { courseCode: "AIS-PP1", courseDescription: "Primary Plus 1", className: "AIS PriPlus1 UP Fri 10:30 AM - 12:30 PM T1", bookingType: "Regular booking", status: "Booked", start: "11.09.2026", end: "06.11.2026", bookingDate: "17.09.2026" },
        { courseCode: "HLP-PP1", courseDescription: "Primary Plus 1", className: "HLP NCA PriPlus1 UP Fri 10:30 AM - 12:30 PM T1", bookingType: "Regular booking", status: "Booking Cancelled", start: "11.09.2026", end: "06.11.2026", bookingDate: "03.09.2026" },
        { courseCode: "CTS-PP1", courseDescription: "Primary Plus 1", className: "CTS Primary Plus 1 LP Fri 2:00 PM - 4:00 PM T4", bookingType: "Waiting list registration", status: "Booked", start: "17.04.2026", end: "26.06.2026", bookingDate: "08.04.2026" },
        { courseCode: "CTS-PP1", courseDescription: "Primary Plus 1", className: "CTS Primary Plus 1 LP Fri 10:30 AM - 12:30 PM T4", bookingType: "Waiting list registration", status: "Booked", start: "17.04.2026", end: "26.06.2026", bookingDate: "08.04.2026" },
        { courseCode: "CTS-PP1", courseDescription: "Primary Plus 1", className: "CTS Primary Plus 1 LP Fri 1:00 PM - 3:00 PM T3", bookingType: "Regular booking", status: "Booked", start: "06.02.2026", end: "03.04.2026", bookingDate: "17.10.2025" },
        { courseCode: "CTS-PP1", courseDescription: "Primary Plus 1", className: "CTS Primary Plus 1 LP Fri 9:30 AM - 11:30 AM T2", bookingType: "Regular booking", status: "Booked", start: "14.11.2025", end: "23.01.2026", bookingDate: "17.10.2025" },
      ],
      notes: [],
    });
    const mp = meralAnalysis.progression;
    assert(
      "0060862530 T4 Waitlist Exclusion",
      "Primary Plus 1 student with T4 Waitlist rows does NOT mark T4 attended and does NOT falsely upgrade",
      Boolean(
        mp &&
          !mp.winterBooked.includes("T4") &&
          mp.winterBooked.join(",") === "T1,T2,T3" &&
          mp.totalEffectiveBooked === 3 &&
          meralAnalysis.waitlistExcludedCount === 2 &&
          mp.isUpgradeReadyNow === false &&
          mp.recommendedBookingLevel === "Primary Plus 1"
      ),
      mp
        ? `winterBooked=[${mp.winterBooked.join(",")}], total=${mp.totalEffectiveBooked}, wlExcl=${meralAnalysis.waitlistExcludedCount}, ready=${mp.isUpgradeReadyNow}, rec=${mp.recommendedBookingLevel}`
        : "no progression"
    );

    // B1 8/8 with Summer Course makeup (4 B1.1 + 2 B1.2 + Summer 1 + Summer 2) => Upgrades to Upper Secondary Plus B2.1
    const b1SummerCompleteAnalysis = KB.analyzeSapStudentAndHistory({
      student: { dob: "20.10.2009", level: "B1.1", age: 17 },
      bookings: [
        { course: "OCT-USB1.1", courseDescription: "Upper Secondary Plus B1.1", classShort: "OCT USecPlus B1.1 T1", session: "2025 YL Term 1", bookingType: "Regular booking", status: "Booked", begin: "11.09.2025", end: "06.11.2025" },
        { course: "OCT-USB1.1", courseDescription: "Upper Secondary Plus B1.1", classShort: "OCT USecPlus B1.1 T2", session: "2025 YL Term 2", bookingType: "Regular booking", status: "Booked", begin: "14.11.2025", end: "23.01.2026" },
        { course: "OCT-USB1.1", courseDescription: "Upper Secondary Plus B1.1", classShort: "OCT USecPlus B1.1 T3", session: "2025 YL Term 3", bookingType: "Regular booking", status: "Booked", begin: "07.02.2026", end: "04.04.2026" },
        { course: "OCT-USB1.1", courseDescription: "Upper Secondary Plus B1.1", classShort: "OCT USecPlus B1.1 T4", session: "2025 YL Term 4", bookingType: "Regular booking", status: "Booked", begin: "17.04.2026", end: "27.06.2026" },
        { course: "OCT-USB1.2", courseDescription: "Upper Secondary Plus B1.2", classShort: "OCT USecPlus B1.2 T1", session: "2026 YL Term 1", bookingType: "Regular booking", status: "Booked", begin: "11.09.2026", end: "06.11.2026" },
        { course: "OCT-USB1.2", courseDescription: "Upper Secondary Plus B1.2", classShort: "OCT USecPlus B1.2 T2", session: "2026 YL Term 2", bookingType: "Regular booking", status: "Booked", begin: "14.11.2026", end: "23.01.2027" },
        { course: "OCT-USB1.2", courseDescription: "Upper Secondary Plus B1.2", classShort: "OCT USecPlus B1.2 Summer 1", session: "2026 YL Summer 1", bookingType: "Regular booking", status: "Booked", begin: "01.07.2026", end: "30.07.2026" },
        { course: "OCT-USB1.2", courseDescription: "Upper Secondary Plus B1.2", classShort: "OCT USecPlus B1.2 Summer 2", session: "2026 YL Summer 2", bookingType: "Regular booking", status: "Booked", begin: "01.08.2026", end: "30.08.2026" },
      ],
      notes: [],
    });
    const b1SumP = b1SummerCompleteAnalysis.progression;
    assert(
      "B1 Summer Makeup Progression",
      "B1 reaches 8/8 using Summer S1+S2 (4 B1.1 + 2 B1.2 + 2 Summer) => ready for Upper Secondary Plus B2.1",
      Boolean(
        b1SumP &&
          b1SumP.requiredTerms === 8 &&
          b1SumP.totalEffectiveBooked === 8 &&
          b1SumP.isUpgradeReadyNow === true &&
          b1SumP.recommendedBookingLevel === "Upper Secondary Plus B2.1"
      ),
      b1SumP
        ? `total=${b1SumP.totalEffectiveBooked}/${b1SumP.requiredTerms}, ready=${b1SumP.isUpgradeReadyNow}, rec=${b1SumP.recommendedBookingLevel}`
        : "no progression"
    );

    // B2 8-term rule: 4 B2.1 + 3 B2.2 = 7/8 (not ready); 4 B2.1 + 4 B2.2 = 8/8 => Upper Secondary Plus C1.1
    const b2Seven = KB.analyzeSapStudentAndHistory({
      student: { dob: "20.10.2009", level: "B2.1", age: 17 },
      bookings: [
        { course: "OCT-USB2.1", courseDescription: "Upper Secondary Plus B2.1", classShort: "OCT USecPlus B2.1 T1", session: "2025 YL Term 1", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.1", courseDescription: "Upper Secondary Plus B2.1", classShort: "OCT USecPlus B2.1 T2", session: "2025 YL Term 2", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.1", courseDescription: "Upper Secondary Plus B2.1", classShort: "OCT USecPlus B2.1 T3", session: "2025 YL Term 3", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.1", courseDescription: "Upper Secondary Plus B2.1", classShort: "OCT USecPlus B2.1 T4", session: "2025 YL Term 4", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.2", courseDescription: "Upper Secondary Plus B2.2", classShort: "OCT USecPlus B2.2 T1", session: "2026 YL Term 1", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.2", courseDescription: "Upper Secondary Plus B2.2", classShort: "OCT USecPlus B2.2 T2", session: "2026 YL Term 2", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.2", courseDescription: "Upper Secondary Plus B2.2", classShort: "OCT USecPlus B2.2 T3", session: "2026 YL Term 3", bookingType: "Regular booking", status: "Booked" },
      ],
      notes: [],
    }).progression;
    const b2Eight = KB.analyzeSapStudentAndHistory({
      student: { dob: "20.10.2009", level: "B2.1", age: 17 },
      bookings: [
        { course: "OCT-USB2.1", courseDescription: "Upper Secondary Plus B2.1", classShort: "OCT USecPlus B2.1 T1", session: "2025 YL Term 1", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.1", courseDescription: "Upper Secondary Plus B2.1", classShort: "OCT USecPlus B2.1 T2", session: "2025 YL Term 2", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.1", courseDescription: "Upper Secondary Plus B2.1", classShort: "OCT USecPlus B2.1 T3", session: "2025 YL Term 3", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.1", courseDescription: "Upper Secondary Plus B2.1", classShort: "OCT USecPlus B2.1 T4", session: "2025 YL Term 4", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.2", courseDescription: "Upper Secondary Plus B2.2", classShort: "OCT USecPlus B2.2 T1", session: "2026 YL Term 1", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.2", courseDescription: "Upper Secondary Plus B2.2", classShort: "OCT USecPlus B2.2 T2", session: "2026 YL Term 2", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.2", courseDescription: "Upper Secondary Plus B2.2", classShort: "OCT USecPlus B2.2 T3", session: "2026 YL Term 3", bookingType: "Regular booking", status: "Booked" },
        { course: "OCT-USB2.2", courseDescription: "Upper Secondary Plus B2.2", classShort: "OCT USecPlus B2.2 T4", session: "2026 YL Term 4", bookingType: "Regular booking", status: "Booked" },
      ],
      notes: [],
    }).progression;
    assert(
      "B2 8-Term Progression",
      "B2 requires 8 terms (4 B2.1 + 4 B2.2) to advance to Upper Secondary Plus C1.1",
      Boolean(
        b2Seven &&
          b2Seven.requiredTerms === 8 &&
          b2Seven.totalEffectiveBooked === 7 &&
          b2Seven.isUpgradeReadyNow === false &&
          b2Eight &&
          b2Eight.requiredTerms === 8 &&
          b2Eight.totalEffectiveBooked === 8 &&
          b2Eight.isUpgradeReadyNow === true &&
          b2Eight.recommendedBookingLevel === "Upper Secondary Plus C1.1"
      ),
      `b2_7=${b2Seven && b2Seven.totalEffectiveBooked}/${b2Seven && b2Seven.requiredTerms} ready=${b2Seven && b2Seven.isUpgradeReadyNow}, b2_8=${b2Eight && b2Eight.totalEffectiveBooked}/${b2Eight && b2Eight.requiredTerms} ready=${b2Eight && b2Eight.isUpgradeReadyNow} rec=${b2Eight && b2Eight.recommendedBookingLevel}`
    );

    const actionMs = (b) => {
      const d = KB.parseFlexibleDate(b.bookingDate);
      const dateMs = d ? d.getTime() : 0;
      const t = String(b.bookingTime || "").trim();
      const m = t.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
      let timeMs = 0;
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
    };
    const sameDayRows = [
      { id: "earliest", bookingDate: "02.09.2026", bookingTime: "15:57:45" },
      { id: "third", bookingDate: "02.09.2026", bookingTime: "16:00:37" },
      { id: "latest", bookingDate: "02.09.2026", bookingTime: "16:00:38" },
      { id: "second", bookingDate: "02.09.2026", bookingTime: "15:59:08" },
    ].sort((a, b) => actionMs(b) - actionMs(a));
    assert(
      "Newest-First Action Sort",
      "Same-day actions sort strictly descending by bookingDate + bookingTime (newest on top)",
      sameDayRows.map((x) => x.id).join(",") === "latest,third,second,earliest",
      `order=${sameDayRows.map((x) => `${x.id}(${x.bookingTime})`).join(" -> ")}`
    );

    // =========================================================================
    // 5d. 6-Month Attendance Gap -> New Placement Test Required (v9.7)
    // =========================================================================
    const gapRefDate = new Date(2026, 11, 7); // 07.12.2026
    const child6mGap = KB.analyzeSapStudentAndHistory(
      { dob: "10.05.2016", level: "UP Primary Plus 2" },
      [
        { courseCode: "OCT-UPP2", courseDescription: "UP Primary Plus 2", className: "OCT UPP2 Fri T3", bookingType: "Regular booking", status: "Booked", end: "07.06.2026", start: "10.04.2026", bookingDate: "01.04.2026" },
        { courseCode: "OCT-UPP2", courseDescription: "UP Primary Plus 2", className: "OCT UPP2 Sat T1", bookingType: "Waiting list registration", status: "Booked", end: "07.11.2026", start: "12.09.2026", bookingDate: "02.09.2026" },
        { courseCode: "OCT-UPP2", courseDescription: "UP Primary Plus 2", className: "OCT UPP2 Fri T1", bookingType: "Reservation", status: "Prebooking Cancelled", end: "06.11.2026", start: "11.09.2026", bookingDate: "05.09.2026" },
      ],
      gapRefDate
    );
    const child5mRecent = KB.analyzeSapStudentAndHistory(
      { dob: "10.05.2016", level: "UP Primary Plus 2" },
      [
        { courseCode: "OCT-UPP2", courseDescription: "UP Primary Plus 2", className: "OCT UPP2 Sat T4", bookingType: "Regular booking", status: "Booked", end: "27.06.2026", start: "18.04.2026", bookingDate: "01.04.2026" },
      ],
      gapRefDate
    );
    const earlyYearsGap = KB.analyzeSapStudentAndHistory(
      { dob: "10.05.2022", level: "Early Years 2 (Ducks)" },
      [
        { courseCode: "OCT-EY2", courseDescription: "Early Years 2 Ducks", className: "OCT Ducks T2", bookingType: "Regular booking", status: "Booked", end: "01.01.2026", start: "10.11.2025", bookingDate: "01.11.2025" },
      ],
      gapRefDate
    );
    const childWithNewerPT = KB.analyzeSapStudentAndHistory(
      { dob: "10.05.2016", level: "UP Primary Plus 2" },
      [
        { courseCode: "OCT-UPP2", courseDescription: "UP Primary Plus 2", className: "OCT UPP2 T2", bookingType: "Regular booking", status: "Booked", end: "01.03.2026", start: "05.01.2026", bookingDate: "01.01.2026" },
        { courseCode: "EG OCT-YLCons", courseDescription: "EG YL Consultation Nov26", className: "EG YL Consultation", bookingType: "Regular booking", status: "Completed with Success", bookingDate: "01.11.2026", actualStartDate: "01.11.2026" },
      ],
      gapRefDate
    );
    assert(
      "6-Month Gap New PT Rule",
      "Child with >=6M since last attended course end needs New PT (ignores waitlist/cancelled, exempts EY & newer PT)",
      Boolean(
        child6mGap.needsNewPTDueToInactivity === true &&
          child6mGap.ptRequired === true &&
          child6mGap.monthsSinceLastCourseEnd === 6 &&
          child5mRecent.needsNewPTDueToInactivity === false &&
          child5mRecent.ptRequired === false &&
          earlyYearsGap.needsNewPTDueToInactivity === false &&
          childWithNewerPT.needsNewPTDueToInactivity === false
      ),
      `6mGap=${child6mGap.needsNewPTDueToInactivity}(m=${child6mGap.monthsSinceLastCourseEnd}), 5m=${child5mRecent.needsNewPTDueToInactivity}, ey=${earlyYearsGap.needsNewPTDueToInactivity}, newPT=${childWithNewerPT.needsNewPTDueToInactivity}`
    );

    // =========================================================================
    // 5e. V_LIST Seat Capacity & Nested Table Row Parsing (v9.9)
    // =========================================================================
    const mockVListPopupHtml = `
      <table id="WD0575" ct="ST" data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.DYNAMIC_TABLE"}}}'>
        <tbody id="WD0575-contentTBody">
          <tr rt="2">
            <th id="WD057A" subct="HC" lsdata='{"2":"SELECTIONCOLUMN","3":"SELECTION_TOGGLE"}'></th>
            <th id="WD057B" subct="HC"><table><tr><td><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.E_STEXT_EC"}}}' lsdata='{"1":"Class"}'>Class</span></td></tr></table></th>
            <th id="WD057F" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.EV_BEGDA_EC"}}}' lsdata='{"1":"Class start date"}'>Class start date</span></th>
            <th id="WD0583" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.EV_ENDDA_EC"}}}' lsdata='{"1":"Class end date"}'>Class end date</span></th>
            <th id="WD0587" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.F_SHORT_EC"}}}' lsdata='{"1":"Location"}'>Location</span></th>
            <th id="WD058B" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.SM_LEVEL_EC"}}}' lsdata='{"1":"Academic Level"}'>Academic Level</span></th>
            <th id="WD058F" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.PERYR_EC"}}}' lsdata='{"1":"Year"}'>Year</span></th>
            <th id="WD0593" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.PERIT_EC"}}}' lsdata='{"1":"Session"}'>Session</span></th>
            <th id="WD0597" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.CAPA_REMAIN_EC"}}}' lsdata='{"1":"Remain. capacity"}'>Remain. capacity</span></th>
            <th id="WD059B" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.CAPA_OPTIMUM_EC"}}}' lsdata='{"1":"Opt. capacity"}'>Opt. capacity</span></th>
            <th id="WD059F" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.CAPA_MAXIMUM_EC"}}}' lsdata='{"1":"Max. capacity"}'>Max. capacity</span></th>
            <th id="WD05A3" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.REMAIN_OPT_CAPA_EC"}}}' lsdata='{"1":"Remain.Opt.Capacity. from keydate on"}'>Remain.Opt.Capacity</span></th>
            <th id="WD05A7" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.D_STEXT_EC"}}}' lsdata='{"1":"Event type"}'>Event type</span></th>
            <th id="WD05AB" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.D_AGEFROM_EC"}}}' lsdata='{"1":"Age from"}'>Age from</span></th>
            <th id="WD05AF" subct="HC"><span data-hint='{"WebAssistant":{"id":{"id":"FPM_LIST_UIBB.ID_00010025:V_LIST.D_AGETO_EC"}}}' lsdata='{"1":"Age to"}'>Age to</span></th>
          </tr>
          <tr rr="1" id="WD0575-mrss-cont-none-Row-0">
            <td id="WD05B1" subct="SC"></td>
            <td id="WD05B2" subct="STC"><span>AIS PriPlus3 UP Fri 9:30-11:30 T3</span></td>
            <td id="WD05B3" subct="STC"><span>29.01.2027</span></td>
            <td id="WD05B4" subct="STC"><span>09.04.2027</span></td>
            <td id="WD05B5" subct="STC"><span>EG AIS</span></td>
            <td id="WD05B6" subct="STC"><table ct="GL"><tbody><tr><td ct="GLC"><span>Primary Plus 3</span></td></tr></tbody></table></td>
            <td id="WD05B7" subct="STC"><span>2026</span></td>
            <td id="WD05B8" subct="STC"><span>2026 YL Term 3</span></td>
            <td id="WD05B9" subct="STC"><span>11</span></td>
            <td id="WD05BA" subct="STC"><span>14</span></td>
            <td id="WD05BB" subct="STC"><span>16</span></td>
            <td id="WD05BC" subct="STC"><span>9</span></td>
            <td id="WD05BD" subct="STC"><span>16 Lessons</span></td>
            <td id="WD05BE" subct="STC"><span>9</span></td>
            <td id="WD05BF" subct="STC"><span>11</span></td>
          </tr>
          <tr rr="2" id="WD0575-mrss-cont-none-Row-1">
            <td id="WD05C1" subct="SC"></td>
            <td id="WD05C2" subct="STC"><span>AIS PriPlus3 LP Fri 15:30-17:30 T3</span></td>
            <td id="WD05C3" subct="STC"><span>29.01.2027</span></td>
            <td id="WD05C4" subct="STC"><span>09.04.2027</span></td>
            <td id="WD05C5" subct="STC"><span>EG AIS</span></td>
            <td id="WD05C6" subct="STC"><table ct="GL"><tbody><tr><td ct="GLC"><span>Primary Plus 3</span></td></tr></tbody></table></td>
            <td id="WD05C7" subct="STC"><span>2026</span></td>
            <td id="WD05C8" subct="STC"><span>2026 YL Term 3</span></td>
            <td id="WD05C9" subct="STC"><span>0</span></td>
            <td id="WD05CA" subct="STC"><span>14</span></td>
            <td id="WD05CB" subct="STC"><span>16</span></td>
            <td id="WD05CC" subct="STC"><span>0</span></td>
            <td id="WD05CD" subct="STC"><span>16 Lessons</span></td>
            <td id="WD05CE" subct="STC"><span>9</span></td>
            <td id="WD05CF" subct="STC"><span>11</span></td>
          </tr>
        </tbody>
      </table>`;
    const parsedVList = SAP ? SAP.parseRegistrationClasses(mockVListPopupHtml) : [];
    assert(
      "V_LIST Seat Capacity Parsing",
      "parseRegistrationClasses survives nested <table ct='GL'> cells and parses remaining/opt/max seats, session & eventType",
      Boolean(
        parsedVList.length === 2 &&
          parsedVList[0].remainingCapacityNum === 11 &&
          parsedVList[0].remainCapacity === 11 &&
          parsedVList[0].optCapacity === "14" &&
          parsedVList[0].maxCapacity === 16 &&
          parsedVList[0].session === "2026 YL Term 3" &&
          parsedVList[0].eventType === "16 Lessons" &&
          parsedVList[1].remainingCapacityNum === 0 &&
          parsedVList[1].maxCapacity === 16
      ),
      parsedVList[0]
        ? `r1: rem=${parsedVList[0].remainingCapacityNum}/${parsedVList[0].maxCapacity}, sess='${parsedVList[0].session}', ev='${parsedVList[0].eventType}'; r2: rem=${parsedVList[1] && parsedVList[1].remainingCapacityNum}`
        : `count=${parsedVList.length}`
    );

    // =========================================================================
    // 5f. Cross-Child / Sibling Schedule Slot Matching (v10.0)
    // =========================================================================
    const child1ClsExactMatch = {
      className: "AIS PriPlus3 UP Fri 9:30 AM - 11:30 AM T3",
      session: "2026 YL Term 3",
      academicLevel: "Primary Plus 3",
      _centreKey: "05001677",
      _centreName: "New Cairo",
      _courseCode: "AIS-PP3",
      remainingCapacityNum: 5,
      maxCapacity: 16,
    };
    const child1ClsDifferentBranch = {
      className: "OCT PriPlus3 UP Fri 9:30 AM - 11:30 AM T3",
      session: "2026 YL Term 3",
      academicLevel: "Primary Plus 3",
      _centreKey: "05001355",
      _centreName: "6th of October",
      _courseCode: "OCT-PP3",
      remainingCapacityNum: 8,
      maxCapacity: 16,
    };
    const child2SiblingWorkspace = {
      studentId: "0061267199",
      fullName: "Omar Fahd",
      firstName: "Omar",
      level: "Secondary Plus A1",
      classesList: [
        {
          className: "AIS SecPlus A1 Fri 09:30-11:30 T3",
          session: "2026 YL Term 3",
          academicLevel: "Secondary Plus A1",
          _centreKey: "05001677",
          _courseCode: "AIS-SA1",
          remainingCapacityNum: 4,
          maxCapacity: 16,
        },
      ],
    };
    const child3DayOnlyWorkspace = {
      studentId: "0061267205",
      fullName: "Salma Fahd",
      firstName: "Salma",
      level: "Primary Plus 1",
      classesList: [
        {
          className: "AIS PriPlus1 UP Fri 12:00 PM - 2:00 PM T3",
          session: "2026 YL Term 3",
          academicLevel: "Primary Plus 1",
          _centreKey: "05001677",
          _courseCode: "AIS-PP1",
          remainingCapacityNum: 7,
          maxCapacity: 16,
        },
      ],
    };
    const slotKeyCheck = SAP && SAP.buildClassSlotKeys ? SAP.buildClassSlotKeys(child1ClsExactMatch) : {};
    const sibMatchRes = SAP && SAP.computeSiblingScheduleMatches
      ? SAP.computeSiblingScheduleMatches(
          [child1ClsExactMatch, child1ClsDifferentBranch],
          [child2SiblingWorkspace, child3DayOnlyWorkspace]
        )
      : null;
    const exactHitsForC1 = sibMatchRes ? (sibMatchRes.exactMap.get(child1ClsExactMatch) || []) : [];
    const dayHitsForC1 = sibMatchRes ? (sibMatchRes.dayMap.get(child1ClsExactMatch) || []) : [];
    const hitsForOtherBranch = sibMatchRes
      ? ((sibMatchRes.exactMap.get(child1ClsDifferentBranch) || []).length + (sibMatchRes.dayMap.get(child1ClsDifferentBranch) || []).length)
      : -1;
    assert(
      "Sibling Slot Matching",
      "Matches exact Branch+Term+Day+Time across different levels (Omar), flags Same Day diff time (Salma), ignores other branches",
      Boolean(
        slotKeyCheck.exactKey === "AIS|T3|fri|09:30-11:30" &&
          sibMatchRes &&
          sibMatchRes.totalOtherKidsWithSchedules === 2 &&
          sibMatchRes.matchedExactRowCount === 1 &&
          exactHitsForC1.length === 1 &&
          exactHitsForC1[0].firstName === "Omar" &&
          dayHitsForC1.length === 1 &&
          dayHitsForC1[0].firstName === "Salma" &&
          hitsForOtherBranch === 0
      ),
      `key=${slotKeyCheck.exactKey}, exact=${exactHitsForC1.map((x) => x.firstName).join(",")}, day=${dayHitsForC1.map((x) => x.firstName).join(",")}, otherBranch=${hitsForOtherBranch}`
    );

    // =========================================================================
    // 5g. Recent Students Max-5 LRU, Large-Account >5 Retention & Strict Sibling Filtering (v10.1)
    // =========================================================================
    if (SAP && SAP.updateRecentStudentsList && SAP.resolveSiblingGroupMembers) {
      let recList = [];
      const mkEntry = (id, name, fg) => ({
        studentNumber: id,
        studentId: id,
        fullName: name,
        familyGroupId: fg || "",
      });

      // 1. Add 5 normal distinct searches -> keeps max 5 with newest at index 0
      for (let i = 1; i <= 5; i++) {
        recList = SAP.updateRecentStudentsList(recList, mkEntry(`006100000${i}`, `Student ${i}`), {
          maxCount: 5,
          activeGroupIds: [`006100000${i}`],
        });
      }
      // Add Student 6 -> Student 1 (oldest #5) is evicted, Student 6 becomes #1
      recList = SAP.updateRecentStudentsList(recList, mkEntry("0061000006", "Student 6"), {
        maxCount: 5,
        activeGroupIds: ["0061000006"],
      });
      // Re-open Student 3 -> Student 3 moves to #1 without duplicating or evicting anyone
      recList = SAP.updateRecentStudentsList(recList, mkEntry("0061000003", "Student 3"), {
        maxCount: 5,
        activeGroupIds: ["0061000003"],
      });
      const orderBasicOk =
        recList.length === 5 &&
        recList[0].studentNumber === "0061000003" &&
        recList[1].studentNumber === "0061000006" &&
        !recList.some((x) => x.studentNumber === "0061000001");

      // 2. Large account with 7 people (>5) viewed in same group -> keeps all 7 while staying in that account
      const bigGroupIds = [1, 2, 3, 4, 5, 6, 7].map((n) => `006200000${n}`);
      let bigList = recList.slice();
      bigGroupIds.forEach((gid, idx) => {
        bigList = SAP.updateRecentStudentsList(bigList, mkEntry(gid, `BigFam Kid ${idx + 1}`, "fg_big"), {
          maxCount: 5,
          activeGroupIds: bigGroupIds,
        });
      });
      const keptAllSevenOk = bigList.length === 7 && bigList[0].studentNumber === "0062000007";

      // 3. Next search (unrelated solo Student Z) snaps Recent back to 5, Student Z at #1, oldest evicted
      const afterNextSearch = SAP.updateRecentStudentsList(bigList, mkEntry("0063000001", "Student Z", "fg_z"), {
        maxCount: 5,
        activeGroupIds: ["0063000001"],
      });
      const trimmedBackToFiveOk =
        afterNextSearch.length === 5 &&
        afterNextSearch[0].studentNumber === "0063000001" &&
        afterNextSearch[1].studentNumber === "0062000007" &&
        !afterNextSearch.some((x) => x.studentNumber === "0062000001");

      assert(
        "Recent Students Max-5 & Large-Account LRU",
        "Keeps max 5 (newest #1, shifts others), preserves >5 members of active large account, trims back to 5 on next search",
        Boolean(orderBasicOk && keptAllSevenOk && trimmedBackToFiveOk),
        `basicLen=${recList.length}, first=${recList[0].studentNumber}, bigLen=${bigList.length}, afterNextLen=${afterNextSearch.length}`
      );

      // 4. Strict sibling filtering: never leaks unrelated recent students, blocks duplicate same-student, links siblings by verified contact
      const mockGroups = {
        fg_fam: [
          { studentNumber: "0064000001", fullName: "Ziena Fahd", familyGroupId: "fg_fam" },
          { studentNumber: "0064000002", fullName: "Omar Fahd", familyGroupId: "fg_fam" },
        ],
        fg_dup: [
          { studentNumber: "0065000001", fullName: "Alaa Hussein", familyGroupId: "fg_dup" },
          { studentNumber: "0065000002", fullName: "Alaa Hussein", familyGroupId: "fg_dup" },
        ],
        fg_solo: [
          { studentNumber: "0066000001", fullName: "Mahmoud Amr", familyGroupId: "fg_solo" },
        ],
      };
      const mockMap = {
        "0064000001": "fg_fam",
        "0064000002": "fg_fam",
        "0065000001": "fg_dup",
        "0065000002": "fg_dup",
        "0066000001": "fg_solo",
      };
      const mockCache = {
        "0066000001": { profile: { studentId: "0066000001", fullName: "Mahmoud Amr", phone: "01012345678", email: "parent@testdomain.org" } },
        "0067000001": { profile: { studentId: "0067000001", fullName: "Youssef Amr", phone: "+20 1012345678", email: "" } },
        "0068000001": { profile: { studentId: "0068000001", fullName: "Stranger Student", phone: "01099998888", email: "noreply@britishcouncil.org" } },
      };

      const resFam = SAP.resolveSiblingGroupMembers({
        activeStudentId: "0064000001",
        currentResults: mockGroups.fg_fam,
        familyGroups: mockGroups,
        studentFamilyMap: mockMap,
        cache: mockCache,
        recentStudents: [{ studentNumber: "0068000001", fullName: "Stranger Student" }],
      });
      const resDup = SAP.resolveSiblingGroupMembers({
        activeStudentId: "0065000001",
        currentResults: mockGroups.fg_dup,
        familyGroups: mockGroups,
        studentFamilyMap: mockMap,
        cache: mockCache,
        recentStudents: [],
      });
      const resSoloNoLeak = SAP.resolveSiblingGroupMembers({
        activeStudentId: "0068000001",
        currentResults: [{ studentNumber: "0068000001", fullName: "Stranger Student" }],
        familyGroups: mockGroups,
        studentFamilyMap: mockMap,
        cache: mockCache,
        recentStudents: [
          { studentNumber: "0064000001", fullName: "Ziena Fahd" },
          { studentNumber: "0064000002", fullName: "Omar Fahd" },
        ],
      });
      const resIdSiblings = SAP.resolveSiblingGroupMembers({
        activeStudentId: "0066000001",
        currentResults: mockGroups.fg_solo,
        familyGroups: mockGroups,
        studentFamilyMap: mockMap,
        cache: mockCache,
        recentStudents: [
          { studentNumber: "0067000001", fullName: "Youssef Amr" },
          { studentNumber: "0068000001", fullName: "Stranger Student" },
        ],
      });

      assert(
        "Strict Sibling Filtering",
        "Shows only real siblings, excludes unrelated recent searches, suppresses duplicate same-student accounts, and links separately searched siblings sharing phone",
        Boolean(
          resFam.members.length === 2 &&
            resFam.siblingIds.has("0064000002") &&
            !resFam.siblingIds.has("0068000001") &&
            resDup.isDuplicateSameStudent === true &&
            resDup.members.length === 0 &&
            resSoloNoLeak.members.length === 0 &&
            resIdSiblings.siblingIds.has("0067000001") &&
            !resIdSiblings.siblingIds.has("0068000001")
        ),
        `fam=${resFam.members.length}, dup=${resDup.isDuplicateSameStudent}, solo=${resSoloNoLeak.members.length}, phoneLinked=${Array.from(resIdSiblings.siblingIds).join(",")}`
      );
    }

    // =========================================================================
    // 5b. SAP OData Service Unit Tests (Date/Time, Branch Matcher, FPL9 Mapper)
    // =========================================================================
    if (Svc && Svc.odata) {
      const od = Svc.odata;
      const dParsed = od.parseODataDate("/Date(1768435200000)/");
      const tParsed = od.parseODataTime("PT09H00M00S");
      assert(
        "SAP OData",
        "Parses SAP OData V2 /Date(...) and Edm.Time PT.. strings accurately",
        dParsed === "2026-01-15" && tParsed === "09:00",
        `date=${dParsed}, time=${tParsed}`
      );

      const mockCentreClasses = [
        { courseCode: "AGU-BCE", classTitle: "AGU British Council English 10L" },
        { courseCode: "AGU-IELTS AD", classTitle: "AGU-IELTS Coach Sun/Mon18:00-19:30 A T4" },
        { courseCode: "AGU-LTWT", classTitle: "AGU Timmy Ducks Sat10:00" },
      ];
      assert(
        "SAP OData",
        "branchHasCourseInOData matches exact, IELTS AD alias, LTWT alias, skips absent courses, and never false-skips empty cache",
        od.branchHasCourseInOData(mockCentreClasses, "AGU-BCE", "BCE") === true &&
          od.branchHasCourseInOData(mockCentreClasses, "AGU-IELTS", "IELTS") === true &&
          od.branchHasCourseInOData(mockCentreClasses, "AGU-LTWT", "LTWT") === true &&
          od.branchHasCourseInOData(mockCentreClasses, "AGU-PP6", "PP6") === false &&
          od.branchHasCourseInOData([], "AGU-PP6", "PP6") === true,
        "BCE=true, IELTS=true, LTWT=true, absent PP6=false, emptyCache=true"
      );

      const mappedBal = od.toAccountBalanceResult([
        {
          businessPartner: "61330599",
          documentNumber: "10001",
          itemNumber: "001",
          itemText: "Course Fee",
          documentType: "F1",
          amount: 5000,
          currency: "EGP",
          isOpen: false,
          documentDate: "2026-01-10",
          dueDate: "2026-01-15",
          courseCode: "AGU-BCE",
          courseName: "British Council English",
          clearingDocument: "90001",
        },
        {
          businessPartner: "61330599",
          documentNumber: "20001",
          itemNumber: "001",
          itemText: "Card Payment",
          documentType: "CP",
          amount: -5000,
          currency: "EGP",
          isOpen: false,
          documentDate: "2026-01-10",
          dueDate: "2026-01-10",
          courseCode: "AGU-BCE",
          clearingDocument: "90001",
        },
      ]);
      assert(
        "SAP OData",
        "toAccountBalanceResult maps OData FPL9 items into SAPClient.parseAccountBalance schema",
        Boolean(
          mappedBal &&
            mappedBal.fetchedFromSap === true &&
            mappedBal.source === "odata" &&
            mappedBal.isSettled === true &&
            mappedBal.open === 0 &&
            mappedBal.debit === 5000 &&
            mappedBal.credit === 5000 &&
            mappedBal.payments.length === 1 &&
            mappedBal.payments[0].netAmount === 5000
        ),
        `open=${mappedBal.open}, debit=${mappedBal.debit}, credit=${mappedBal.credit}, payments=${mappedBal.payments.length}`
      );
    }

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
