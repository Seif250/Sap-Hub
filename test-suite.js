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
    // 5. Optional Live SAP FPL9 Smoke Test (when options.live === true)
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
