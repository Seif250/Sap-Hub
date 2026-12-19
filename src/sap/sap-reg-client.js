// ============================================================================
// SAP Registration & Live Class Schedules Parser (ZHER_WA_REGISTRATION)
// Extends window.SAPClient with course resolution, schedule & T&C control parsers
// ============================================================================
(function (global) {
  const {
    decodeHtmlEntities,
    cleanSapCellText,
    parseSapDateToNum,
  } = global.SAPClient;

  const TEACHING_CENTRES = [
    { key: "05001351", sapCentreKey: "05001351", code: "AGU", name: "Agouza Teaching Centre", shortName: "Agouza" },
    { key: "05001353", sapCentreKey: "05001353", code: "CTS", name: "CityStars Teaching Centre", shortName: "CityStars" },
    { key: "05001355", sapCentreKey: "05001355", code: "OCT", name: "6th of October Teaching Centre", shortName: "6th of October" },
    { key: "05001352", sapCentreKey: "05001352", code: "HEL", name: "Heliopolis Teaching Centre", shortName: "Heliopolis" },
    { key: "05001677", sapCentreKey: "05001677", code: "AIS", name: "Aspire School New Cairo", shortName: "New Cairo" },
    { key: "05001354", sapCentreKey: "05001354", code: "ALX", name: "Alexandria Teaching Centre (ALX)", shortName: "Alex (ALX)" },
    { key: "05001354_KLS", sapCentreKey: "05001354", code: "KLS", name: "Alexandria Teaching Centre (KLS)", shortName: "Alex (KLS)" },
  ];

  const ACADEMIC_LEVEL_KEYS = {
    "Pre-School 1": "0200",
    "Pre-School 2": "0202",
    "Early Years": "0200",
    "Primary Starter A": "0220",
    "Primary Starter B": "0222",
    "Primary Plus 1": "0320",
    "Primary Plus 2": "0322",
    "Primary Plus 3": "0324",
    "Primary Plus 4": "0326",
    "Primary Plus 5": "0328",
    "Primary Plus 6": "0330",
    "Secondary Plus A1": "0628",
    "Secondary Plus A2": "0634",
    "Secondary Plus B1.1": "0642",
    "Secondary Plus B1.2": "0644",
    "Secondary Plus B2.1": "0648",
    "Secondary Plus B2.2": "0650",
    "Upper Secondary Plus A1": "0628",
    "Upper Secondary Plus A2": "0634",
    "Upper Secondary Plus B1.1": "0642",
    "Upper Secondary Plus B1.2": "0644",
    "Upper Secondary Plus B2.1": "0648",
    "Upper Secondary Plus B2.2": "0650",
    "Upper Secondary Plus C1.1": "0654",
    "Upper Secondary Plus C1.2": "0656",
    "A0": "0627",
    "Beginner": "0627",
    "Beginner (A0)": "0627",
    "Beginner A": "0627",
    "Beginner B": "0627",
    "Beginner C": "0627",
    "Beginner D": "0627",
    "Beginner E": "0627",
    "A1": "0628",
    "A1.1": "0630",
    "A1.2": "0632",
    "A2": "0634",
    "A2.1": "0636",
    "A2.2": "0638",
    "B1": "0640",
    "B1.1": "0642",
    "B1.2": "0644",
    "B2": "0646",
    "B2.1": "0648",
    "B2.2": "0650",
    "C1": "0652",
    "C1.1": "0654",
    "C1.2": "0656",
    "C2": "0658",
  };

  /**
   * Maps a branch code (e.g. AGU, CTS, OCT) and a student's recommended level
   * to the SAP Course Abbreviation (e.g. AGU-AD Beg, AGU-BCE, AGU-PP1) and sub-filter.
   */
  function resolveSapCourseForLevel(branchCode, levelStr, isAdult = true) {
    const b = String(branchCode || "AGU").toUpperCase();
    const lvl = String(levelStr || "").trim();

    // 1. Beginner A-E or A0
    const begSubMatch = lvl.match(/Beginner\s+([A-E])\b/i) || lvl.match(/\bBeg\s+([A-E])\b/i);
    if (begSubMatch || /Beginner|^A0\b/i.test(lvl)) {
      const subLetter = begSubMatch ? begSubMatch[1].toUpperCase() : "";
      return {
        courseCode: `${b}-AD Beg`,
        courseSuffix: "AD Beg",
        courseType: "BEG",
        academicLevelKey: "0627",
        subLevelFilter: subLetter ? `Beg ${subLetter}` : "",
        label: subLetter ? `Beginner ${subLetter}` : "Beginner",
      };
    }

    // 2. IELTS (Adult or YL)
    if (/IELTS/i.test(lvl)) {
      const suffix = isAdult ? "IELTS" : "IELTS YL";
      return {
        courseCode: `${b}-${suffix}`,
        courseSuffix: isAdult ? "IELTS" : "IELTS YL",
        courseType: "IELTS",
        academicLevelKey: "",
        subLevelFilter: "",
        label: isAdult ? "IELTS Preparation" : "IELTS for Teens",
      };
    }

    // 3. For Adult students (isAdult === true):
    // Adults MUST always map to Adult English (BCE), NEVER to Young Learner courses (PP1-PP6, SA1-SC1, USA2-USC1, EY1-EY3).
    // Even if student has an old YL level on record (e.g. Upper Secondary Plus B1.1), map to BCE with their CEFR level!
    if (isAdult) {
      const cefrMatch = lvl.match(/\b([A-C][12])(?:\.[12])?\b/i);
      const cefr = cefrMatch ? cefrMatch[1].toUpperCase() : "";
      return {
        courseCode: `${b}-BCE`,
        courseSuffix: "BCE",
        courseType: "ADULT",
        academicLevelKey: cefr ? (ACADEMIC_LEVEL_KEYS[cefr] || "") : "",
        subLevelFilter: "",
        label: cefr ? `British Council English (${cefr})` : "British Council English (BCE)",
      };
    }

    // 4. Primary Starter A / B
    const pstMatch = lvl.match(/Starter\s*([AB])/i);
    if (pstMatch) {
      const l = pstMatch[1].toUpperCase();
      return {
        courseCode: `${b}-PSt${l}`,
        courseSuffix: `PSt${l}`,
        courseType: "YL",
        academicLevelKey: l === "A" ? "0220" : "0222",
        subLevelFilter: "",
        label: `Primary Starter ${l}`,
      };
    }

    // 5. Primary Plus 1-6
    const ppMatch = lvl.match(/Primary\s*Plus\s*(\d)/i);
    if (ppMatch) {
      const n = ppMatch[1];
      return {
        courseCode: `${b}-PP${n}`,
        courseSuffix: `PP${n}`,
        courseType: "YL",
        academicLevelKey: ACADEMIC_LEVEL_KEYS[`Primary Plus ${n}`] || "",
        subLevelFilter: "",
        label: `Primary Plus ${n}`,
      };
    }

    // 6. Early Years / Learning Time with Timmy (SAP Course Code = <BRANCH>-LTWT)
    // Inside LTWT, Ducks (4y / EY2) vs Owls (5y / EY3) and lesson counts are filtered on the loaded classes!
    if (/Early\s*Years|Pre-School|Ducks|Owls|\bEY\d?\b|\bLTWT\b|Timmy/i.test(lvl)) {
      if (/Owls|\bEY3\b|Years\s*3/i.test(lvl)) {
        return {
          courseCode: `${b}-LTWT`,
          courseSuffix: "LTWT",
          courseType: "EY",
          eyGroup: "Owls",
          academicLevelKey: "0202",
          subLevelFilter: "",
          label: "Early Years (Owls • 5y)",
        };
      }
      if (/Ducks|\bEY2\b|Years\s*2/i.test(lvl)) {
        return {
          courseCode: `${b}-LTWT`,
          courseSuffix: "LTWT",
          courseType: "EY",
          eyGroup: "Ducks",
          academicLevelKey: "0201",
          subLevelFilter: "",
          label: "Early Years (Ducks • 4y)",
        };
      }
      return {
        courseCode: `${b}-LTWT`,
        courseSuffix: "LTWT",
        courseType: "EY",
        eyGroup: "",
        academicLevelKey: "0200",
        subLevelFilter: "",
        label: "Early Years",
      };
    }

    // 7. Secondary / Upper Secondary Plus (full names or codes like USA1, SA1, USB1.1, etc.)
    const secMatch = lvl.match(/(Upper\s*)?Secondary(?:\s*Plus)?\s*([A-C][12](?:\.[12])?)/i) ||
      lvl.match(/^(US|S)\s*([A-C][12](?:\.[12])?)$/i);
    if (secMatch) {
      const isUpper = Boolean(secMatch[1] && /Upper|US/i.test(secMatch[1]));
      const cefr = secMatch[2].toUpperCase();
      const suffix = `${isUpper ? "US" : "S"}${cefr}`;
      const fullName = `${isUpper ? "Upper " : ""}Secondary Plus ${cefr}`;
      return {
        courseCode: `${b}-${suffix}`,
        courseSuffix: suffix,
        courseType: "YL",
        academicLevelKey: ACADEMIC_LEVEL_KEYS[fullName] || ACADEMIC_LEVEL_KEYS[cefr] || "",
        subLevelFilter: "",
        label: fullName,
      };
    }

    // 8. Adult CEFR levels (A1, A2, B1, B2, C1) -> British Council English (BCE)
    const cefrMatch = lvl.match(/\b([A-C][12](?:\.[12])?)\b/i);
    if (cefrMatch) {
      const cefr = cefrMatch[1].toUpperCase();
      const baseCefr = cefr.slice(0, 2); // A1, A2, B1, B2, C1
      const suffix = isAdult ? "BCE" : `S${cefr}`;
      return {
        courseCode: `${b}-${suffix}`,
        courseSuffix: suffix,
        courseType: isAdult ? "BCE" : "YL",
        academicLevelKey: ACADEMIC_LEVEL_KEYS[baseCefr] || ACADEMIC_LEVEL_KEYS[cefr] || "",
        subLevelFilter: "",
        label: isAdult ? `British Council English (${baseCefr})` : `Secondary ${cefr}`,
      };
    }

    // Default fallback
    const defSuffix = isAdult ? "BCE" : "PP1";
    return {
      courseCode: `${b}-${defSuffix}`,
      courseSuffix: defSuffix,
      courseType: isAdult ? "BCE" : "YL",
      academicLevelKey: "",
      subLevelFilter: "",
      label: lvl || (isAdult ? "British Council English" : "Primary Plus"),
    };
  }

  function stepHexId(wdId, offset = 1) {
    if (!wdId || !/^WD[0-9A-F]+$/i.test(wdId)) return null;
    const num = parseInt(wdId.slice(2), 16) + offset;
    if (isNaN(num) || num <= 0) return null;
    const hex = num < 0x100 ? num.toString(16).toUpperCase().padStart(2, "0") : num.toString(16).toUpperCase().padStart(4, "0");
    return `WD${hex}`;
  }

  function addOneYearToSapDate(sapDateStr) {
    const m = String(sapDateStr || "").trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!m) return "";
    const day = m[1];
    const month = m[2];
    const nextYear = parseInt(m[3], 10) + 1;
    return `${day}.${month}.${nextYear}`;
  }

  const DEFAULT_REG_CONTROLS = {
    centreComboId: "WD62",
    cancelPopupBtn: null,
    okPopupBtn: "WD0FC3",
    saveBtn: null,
    backBtn: "WD028A",
    settingsBtn: "WDAF",
    panelStackId: null,
    headerTabPanelId: null,
    registrationsTabPanelId: null,
    bookingBtnId: null,
    bookingPopupId: null,
    addReservationItemId: null,
    addWaitlistItemId: null,
    courseInputId: "WD02E1",
    yearInputId: "WD030B",
    sessionInputId: "WD0330",
    locationInputId: "WD0397",
    eventTypeInputId: "WD03BF",
    academicLevelInputId: "WD03E6",
    classDescInputId: "WD04A8",
    searchBtnId: "WD0562",
    scheduleTableId: "WD0592",
    serviceListTableId: null,
    tacCheckboxId: "WD1050",
    tacCheckboxIds: [],
    uncheckedTacCheckboxIds: [],
    guardianComboId: null,
    addCollectorBtnId: null,
    collectorStartInputId: null,
    collectorEndInputId: null,
    guardiansList: [],
  };

  function findVListTableId(dec) {
    if (!dec) return null;
    const vListHint =
      dec.match(/id="(WD[0-9A-F]+)"[^>]*V_LIST\.DYNAMIC_TABLE/i) ||
      dec.match(/V_LIST\.DYNAMIC_TABLE[^>]*\bid="(WD[0-9A-F]+)"/i);
    if (vListHint) return vListHint[1];

    const vListRow = dec.match(/<tr[^>]*\bid="(WD[0-9A-F]+)-mrss-cont[^"]*"[^>]*>[\s\S]{0,1500}?V_LIST\.E_STEXT_E/i);
    if (vListRow) return vListRow[1];

    const popupSection = dec.match(/id="WDWL1"[\s\S]{0,6000}/i);
    if (popupSection) {
      const popTbl =
        popupSection[0].match(/id="(WD[0-9A-F]+)-mrss-cont/i) ||
        popupSection[0].match(/<table[^>]+id="(WD[0-9A-F]+)"[^>]*ct="ST/i);
      if (popTbl) return popTbl[1];
    }

    const mrssRe = /id="(WD[0-9A-F]+)-mrss-cont/gi;
    let m;
    while ((m = mrssRe.exec(dec)) !== null) {
      const slice = dec.slice(Math.max(0, m.index - 400), m.index + 800);
      if (!/LIST_VIEW\.(?:DYNAMIC_TABLE|TAC_FPM_CE)/i.test(slice)) return m[1];
    }
    const stMatch =
      dec.match(/<table[^>]+id="(WD[0-9A-F]+)"[^>]*ct="ST/i) ||
      dec.match(/id="(WD[0-9A-F]+)"[^>]+ct="STCS"/i);
    return stMatch ? stMatch[1] : null;
  }

  function parseRegistrationControls(rawXml, includeDefaults = false) {
    const unescaped = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const dec = decodeHtmlEntities(unescaped);

    const findInputByTitle = (titleRe) => {
      const re = new RegExp(`<input[^>]*\\btitle="${titleRe}"[^>]*>`, "gi");
      let m;
      let lastId = null;
      while ((m = re.exec(dec)) !== null) {
        const tag = m[0];
        const idM = tag.match(/\bid="(WD[0-9A-F]+)"/i);
        if (idM) lastId = idM[1];
      }
      return lastId;
    };

    const findSelectOptionInput = (labelRe) => {
      const wdwlIdx = dec.lastIndexOf('id="WDWL1"');
      const scope = wdwlIdx >= 0 ? dec.slice(wdwlIdx) : dec;
      const normalizeId = (rawId) => (rawId ? rawId.replace(/-r$/i, "") : null);

      const inpAttrRe = new RegExp(`<input\\b[^>]*\\b(?:title|aria-label)="${labelRe}"[^>]*>`, "gi");
      let m;
      let found = null;
      while ((m = inpAttrRe.exec(scope)) !== null) {
        const idM = m[0].match(/\bid="(WD[0-9A-F]+)"/i);
        if (idM) found = normalizeId(idM[1]);
      }
      if (found) return found;

      const lblRe = /<label\b[^>]*\blsdata='([^']*)'[^>]*>([\s\S]*?)<\/label>/gi;
      const textExactRe = new RegExp(`^(?:${labelRe})\\s*:?$`, "i");
      const lsTitleRe = new RegExp(`["']3["']\\s*:\\s*["'](?:${labelRe})["']`, "i");
      while ((m = lblRe.exec(scope)) !== null) {
        const tag = m[0];
        const ls = m[1];
        const innerTxt = cleanSapCellText(m[2].replace(/<[^>]+>/g, ""));
        if (lsTitleRe.test(ls) || textExactRe.test(innerTxt)) {
          const targetM =
            ls.match(/["']1["']\s*:\s*["'](WD[0-9A-F]+(?:-r)?)["']/i) ||
            tag.match(/\bfor="(WD[0-9A-F]+(?:-r)?)"/i);
          if (targetM) found = normalizeId(targetM[1]);
        }
      }
      if (found) return found;

      const lblIdRe = new RegExp(`<label\\b[^>]*\\bid="(WD[0-9A-F]+)"[^>]*>[\\s\\S]{0,120}?${labelRe}\\s*:?[\\s\\S]{0,40}?<\\/label>`, "gi");
      while ((m = lblIdRe.exec(scope)) !== null) {
        const lblId = m[1];
        const inpByLbl =
          scope.match(new RegExp(`<input\\b[^>]*\\baria-labelledby="${lblId}"[^>]*\\bid="(WD[0-9A-F]+)"`, "i")) ||
          scope.match(new RegExp(`<input\\b[^>]*\\bid="(WD[0-9A-F]+)"[^>]*\\baria-labelledby="${lblId}"`, "i"));
        if (inpByLbl) found = normalizeId(inpByLbl[1]);
      }
      return found || findInputByTitle(labelRe);
    };

    const findTagIdByHint = (hintRe) => {
      const re = new RegExp(`<[^>]*${hintRe}[^>]*>`, "gi");
      let m;
      while ((m = re.exec(dec)) !== null) {
        const tag = m[0];
        if (/^<label\b/i.test(tag) || /\bct="L"/i.test(tag) || /_LABEL\b/i.test(tag)) {
          const forM = tag.match(/\bfor="(WD[0-9A-F]+)"/i);
          if (forM) return forM[1];
          continue;
        }
        const idM = tag.match(/\bid="(WD[0-9A-F]+)"/i) || tag.match(/\bname="(WD[0-9A-F]+)"/i);
        if (idM) return idM[1];
      }
      return null;
    };

    const findInputByHintOrTitle = (pattern) => {
      // 1. Direct input tag with hint or title
      const directRe1 = new RegExp(`<input[^>]*\\bid="(WD[0-9A-F]+)"[^>]*(?:${pattern})[^>]*>`, "i");
      let m = directRe1.exec(dec);
      if (m) return m[1];

      const directRe2 = new RegExp(`<input[^>]*(?:${pattern})[^>]*\\bid="(WD[0-9A-F]+)"[^>]*>`, "i");
      m = directRe2.exec(dec);
      if (m) return m[1];

      // 2. Container tag (td/span/div) with hint -> look ahead inside chunk for child <input>
      const contRe = new RegExp(`<(?:td|span|div)[^>]*(?:${pattern})[^>]*>`, "gi");
      while ((m = contRe.exec(dec)) !== null) {
        const chunk = dec.slice(m.index, m.index + 800);
        const inputM = chunk.match(/<input[^>]*\bid="(WD[0-9A-F]+)"[^>]*>/i);
        if (inputM) return inputM[1];
      }
      return null;
    };

    const findBtnByText = (txtRe) => {
      const re = new RegExp(`<[^>]*\\bct="B"[^>]*>`, "gi");
      const lsRe = new RegExp(`["']0["']\\s*:\\s*["']${txtRe}["']`, "i");
      let m;
      let foundId = null;
      while ((m = re.exec(dec)) !== null) {
        const tag = m[0];
        if (lsRe.test(tag)) {
          const idM = tag.match(/\bid="(WD[0-9A-F]+)"/i);
          if (idM) foundId = idM[1]; // Take latest match (e.g. active popup OK/Cancel)
        }
      }
      return foundId;
    };

    // PanelStack (WDBD / WD38) and Tabs (Header data vs Registrations)
    let panelStackId = null;
    let activePanelId = null;
    let activePanelTitle = null;
    const pstMatch =
      dec.match(/<table[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="PST"[^>]*lsdata='\{[^']*?"8"\s*:\s*"(WD[0-9A-F]+)"[^']*?"11"\s*:\s*"([^"]+)"/i) ||
      dec.match(/<table[^>]*\bct="PST"[^>]*\bid="(WD[0-9A-F]+)"[^>]*lsdata='\{[^']*?"8"\s*:\s*"(WD[0-9A-F]+)"[^']*?"11"\s*:\s*"([^"]+)"/i) ||
      dec.match(/<table[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="PST"/i);
    if (pstMatch) {
      panelStackId = pstMatch[1];
      if (pstMatch[2]) activePanelId = pstMatch[2];
      if (pstMatch[3]) activePanelTitle = cleanSapCellText(pstMatch[3]);
    }

    let headerTabPanelId = null;
    let registrationsTabPanelId = null;
    const pTagRe = /<div[^>]*\bct="P"[^>]*>/gi;
    let pm;
    while ((pm = pTagRe.exec(dec)) !== null) {
      const tag = pm[0];
      const idM = tag.match(/\bid="(WD[0-9A-F]+)"/i);
      if (!idM) continue;
      if (/"(?:8|10)"\s*:\s*"Header(?:\s+|&#x20;)data"/i.test(tag) || /Header(?:\s+|&#x20;)data/i.test(tag)) {
        headerTabPanelId = idM[1];
        const endIdM = tag.match(/"6"\s*:\s*"(WD[0-9A-F]+)"/i);
        if (endIdM && !registrationsTabPanelId) {
          registrationsTabPanelId = stepHexId(endIdM[1], 1);
        }
        if (/lsPanelStack--panel-selected/i.test(tag)) {
          activePanelId = activePanelId || idM[1];
          activePanelTitle = activePanelTitle || "Header data";
        }
      } else if (/"(?:8|10)"\s*:\s*"Registrations"/i.test(tag) || /Registrations/i.test(tag)) {
        registrationsTabPanelId = idM[1];
        if (/lsPanelStack--panel-selected/i.test(tag)) {
          activePanelId = activePanelId || idM[1];
          activePanelTitle = activePanelTitle || "Registrations";
        }
      }
    }
    if (!registrationsTabPanelId && activePanelTitle === "Registrations" && activePanelId) {
      registrationsTabPanelId = activePanelId;
    }

    // Save button: look for FPM_SAVE in data-hint, then B with "Save"
    let saveBtn = null;
    const saveHintM =
      dec.match(/<[^>]*\bid="(WD[0-9A-F]+)"[^>]*data-hint="[^"]*PAGE_FOOTER[^"]*FPM_SAVE/i) ||
      dec.match(/<[^>]*data-hint="[^"]*PAGE_FOOTER[^"]*FPM_SAVE[^"]*\\bid="(WD[0-9A-F]+)"/i);
    if (saveHintM) {
      saveBtn = saveHintM[1];
    }
    if (!saveBtn) {
      saveBtn = findBtnByText("Save");
    }

    // Booking menu button & POMNI items ("Add reservation" / "Add waitlist booking")
    let bookingBtnId = null;
    let bookingPopupId = null;
    let addReservationItemId = null;
    let addWaitlistItemId = null;

    const bookingBtnM = dec.match(/<div[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="B"[^>]*lsdata='\{[^']*?"0"\s*:\s*"Booking"[^']*?"15"\s*:\s*"(WD[0-9A-F]+)"/i);
    if (bookingBtnM) {
      bookingBtnId = bookingBtnM[1];
      bookingPopupId = bookingBtnM[2];
    }

    const pomniRe = /<tr[^>]*\bct="POMNI"[^>]*>/gi;
    let trM;
    while ((trM = pomniRe.exec(dec)) !== null) {
      const tag = trM[0];
      const idM = tag.match(/\bid="(WD[0-9A-F]+)"/i);
      if (!idM) continue;
      if (/Add\s+reservation/i.test(tag)) {
        addReservationItemId = idM[1];
        // Find enclosing ct="POMN" table right before this POMNI row
        const beforeChunk = dec.slice(Math.max(0, trM.index - 600), trM.index);
        const pomnM = beforeChunk.match(/<table[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="POMN"/i);
        if (pomnM) bookingPopupId = pomnM[1];
        if (!bookingBtnId) bookingBtnId = stepHexId(addReservationItemId, -1);
      } else if (/Add\s+waitlist/i.test(tag)) {
        addWaitlistItemId = idM[1];
      }
    }

    // Registrations table ID & row count (ID_00010018:LIST_VIEW — exclude Course fee & Services ID_00010020)
    // Note: decodeHtmlEntities unescapes &quot; inside data-hint="{"WebAssistant":...}", so match within <table ...> without stopping on inner ".
    let regListTableId = null;
    const regTableM =
      dec.match(/<table\b[^>]*\bid="(WD[0-9A-F]+)"[^>]*ID_00010018:LIST_VIEW\.DYNAMIC_TABLE[^>]*>/i) ||
      dec.match(/<table\b[^>]*ID_00010018:LIST_VIEW\.DYNAMIC_TABLE[^>]*\bid="(WD[0-9A-F]+)"[^>]*>/i);
    if (regTableM) {
      regListTableId = regTableM[1];
    } else {
      const genericTblRe = /<table\b[^>]*\b(?:ID_[0-9A-F]+:)?LIST_VIEW\.DYNAMIC_TABLE[^>]*>/gi;
      let gtM;
      while ((gtM = genericTblRe.exec(dec)) !== null) {
        if (/ID_00010020|V_LIST/i.test(gtM[0])) continue;
        const idM = gtM[0].match(/\bid="(WD[0-9A-F]+)"/i);
        if (idM) {
          regListTableId = idM[1];
          break;
        }
      }
    }
    if (!regListTableId) {
      const stcsM = dec.match(/<(?:table|div)\b[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="STCS"[^>]*lsdata='\{[^']*?["']0["']\s*:\s*["']LIST_VIEW[^']*?'[^>]*>[\s\S]{0,1200}?(?:SM_SHORT_FPM_CE|EVENT_FPM_CE|Course\/Consultation)/i);
      if (stcsM) {
        regListTableId = stcsM[1];
      } else {
        const partialTblRe = /<control-update\b[^>]*\bid="(WD[0-9A-F]+)"[^>]*updateMethod="PARTIAL"[^>]*><content><!\[CDATA\[<table\b[^>]*\b(?:iVisibleContentRowCount|iContentRowCount)[^>]*>([\s\S]{0,2000})/gi;
        let pmTbl;
        while ((pmTbl = partialTblRe.exec(dec)) !== null) {
          if (/SM_SHORT_FPM_CE|EVENT_FPM_CE|SMSTATUS_FPM_CE|ID_00010018/i.test(pmTbl[2]) && !/SERVICE_FPM_CE|ID_00010020/i.test(pmTbl[2])) {
            regListTableId = pmTbl[1];
            break;
          }
        }
      }
    }
    const serviceTblM =
      dec.match(/<table\b[^>]*\bid="(WD[0-9A-F]+)"[^>]*ID_00010020:LIST_VIEW\.DYNAMIC_TABLE[^>]*>/i) ||
      dec.match(/<table\b[^>]*ID_00010020:LIST_VIEW\.DYNAMIC_TABLE[^>]*\bid="(WD[0-9A-F]+)"[^>]*>/i);
    const serviceListTableId = serviceTblM ? serviceTblM[1] : null;
    const hasSpacerFragment = /bIsSpacerFragment="true"/i.test(dec);
    const tableCrcM =
      (regListTableId ? (
        dec.match(new RegExp(`id="${regListTableId}"[^>]*crc="(\\d+)"`, "i")) ||
        dec.match(new RegExp(`<control-update\\b[^>]*\\bid="${regListTableId}"[^>]*>[\\s\\S]{0,400}?\\biContentRowCount="(\\d+)"`, "i"))
      ) : null) ||
      dec.match(/<table\b[^>]*ID_00010018:LIST_VIEW\.DYNAMIC_TABLE[^>]*crc="(\d+)"/i) ||
      dec.match(/<table\b[^>]*crc="(\d+)"[^>]*ID_00010018:LIST_VIEW\.DYNAMIC_TABLE[^>]*>/i) ||
      dec.match(/<table\b[^>]*\biContentRowCount="(\d+)"/i) ||
      dec.match(/<table\b[^>]*\biVisibleContentRowCount="(\d+)"/i);
    const regRowCount = tableCrcM ? parseInt(tableCrcM[1], 10) : 0;

    // TAC checkbox(es) in registration table (LIST_VIEW.TAC_FPM_CE) — supports single & multi-term rows
    // Note: SAP Web Dynpro (FPM_LIST_UIBB_ATS) only emits data-hint="...LIST_VIEW.TAC_FPM_CE..." on Row 1 (rr="1")
    // and the column header, NOT on Row 2 (rr="2"), Row 3 (rr="3"), etc., nor in subsequent delta updates!
    // So we scan all <tr rr="k"> rows of the entire LIST_VIEW table (which spans multiple <tbody iRowIndexOffset="..."> fragments)
    // and pick the Terms & Conditions checkbox (last checkbox column in each row, excluding ct="CB" ComboBoxes).
    let tacCheckboxId = null;
    const tacCheckboxIds = [];
    const uncheckedTacCheckboxIds = [];
    const seenTacIds = new Set();

    const recordTacTag = (cbTag) => {
      if (!cbTag || /CPT_FPM_HEADER/i.test(cbTag)) return;
      // Strictly exclude ComboBox dropdowns (ct="CB")
      if (/\bct="CB\b/i.test(cbTag)) return;
      const idM = cbTag.match(/\bid="(WD[0-9A-F]+)"/i);
      if (!idM) return;
      const id = idM[1];
      const hasExplicitUnchecked = /\baria-checked="false"/i.test(cbTag);
      const isChecked =
        !hasExplicitUnchecked &&
        (/aria-checked="true"/i.test(cbTag) ||
          /(?:["']1["']|\b1)\s*:\s*true/i.test(cbTag) ||
          /(?:^|\s)checked(?:=(?:"(?:checked|true|1|)"|'(?:checked|true|1|)'|true|1))?(?=[\s>\/]|$)/i.test(cbTag));
      if (!seenTacIds.has(id)) {
        seenTacIds.add(id);
        tacCheckboxIds.push(id);
        if (!isChecked) {
          uncheckedTacCheckboxIds.push(id);
        }
      }
    };

    const isCheckboxTag = (tag) => {
      if (!tag || /\bct="CB\b/i.test(tag) || /^<label\b/i.test(tag) || /\bct="L\b/i.test(tag)) return false;
      return (
        /\bct="(?:C|CBX|C_standards)"/i.test(tag) ||
        /\brole="checkbox"/i.test(tag) ||
        /\bclass="[^"]*lsCheckBox/i.test(tag) ||
        /TAC_FPM_CE/i.test(tag) ||
        /\btype="checkbox"/i.test(tag)
      );
    };

    // 1. Scan ALL table rows <tr rr="k"> across dec (excluding popup table V_LIST)
    const trRe = /<tr\b[^>]*\brr="(\d+)"[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch;
    while ((trMatch = trRe.exec(dec)) !== null) {
      if (/V_LIST/i.test(trMatch[0])) continue; // Ignore search popup table rows
      const rr = parseInt(trMatch[1], 10);
      if (!rr || rr < 1) continue;
      const rowHtml = trMatch[2];
      const cbTags = Array.from(
        rowHtml.matchAll(/<(?:span|input|div)\b[^>]*>/gi)
      )
        .map((m) => m[0])
        .filter(isCheckboxTag);
      if (cbTags.length === 0) continue;
      const explicitTac = cbTags.find((t) => /LIST_VIEW\.TAC_FPM_CE/i.test(t));
      // In LIST_VIEW, "Terms and Conditions" is the last checkbox column (after "Vario")
      const chosenTag = explicitTac || cbTags[cbTags.length - 1];
      recordTacTag(chosenTag);
    }

    // 2. Also scan any direct tags with LIST_VIEW.TAC_FPM_CE (in case of partial cell-only delta updates)
    const tacHintRe = /<[^>]*LIST_VIEW\.TAC_FPM_CE[^>]*>/gi;
    let tacM;
    while ((tacM = tacHintRe.exec(dec)) !== null) {
      const tag = tacM[0];
      if (/CPT_FPM_HEADER/i.test(tag) || /^<label\b/i.test(tag) || /\bct="L\b/i.test(tag)) continue;
      if (isCheckboxTag(tag)) {
        recordTacTag(tag);
      } else {
        const chunk = dec.slice(tacM.index, tacM.index + 1200);
        const innerCheck = chunk.match(/<(?:span|input|div)\b[^>]*>/i);
        if (innerCheck && isCheckboxTag(innerCheck[0])) recordTacTag(innerCheck[0]);
      }
    }

    if (uncheckedTacCheckboxIds.length > 0) {
      tacCheckboxId = uncheckedTacCheckboxIds[uncheckedTacCheckboxIds.length - 1];
    } else if (tacCheckboxIds.length > 0) {
      tacCheckboxId = tacCheckboxIds[tacCheckboxIds.length - 1];
    } else {
      tacCheckboxId = findTagIdByHint("LIST_VIEW\\.TAC_FPM_CE");
      if (tacCheckboxId) {
        tacCheckboxIds.push(tacCheckboxId);
        uncheckedTacCheckboxIds.push(tacCheckboxId);
      }
    }

    // Table ID in search popup (strictly prefer V_LIST over background LIST_VIEW)
    const scheduleTableId = findVListTableId(dec) || "WD0592";

    // Guardian / Sponsor / Related Person ComboBox & Guardians List in Header Data
    let guardianComboId =
      findInputByHintOrTitle("FGL2_0265DC6D81EA1EECA6F97BB478815B9C") ||
      findTagIdByHint("FGL2_0265DC6D81EA1EECA6F97BB478815B9C");
    if (!guardianComboId) {
      const cbBpRe = /<input[^>]*\bct="CB"[^>]*\btitle="Business Partner"[^>]*>/gi;
      const cbBpM = cbBpRe.exec(dec);
      if (cbBpM) {
        const idM = cbBpM[0].match(/\bid="(WD[0-9A-F]+)"/i);
        if (idM) guardianComboId = idM[1];
      }
    }

    const guardiansList = [];
    const seenGuardianKeys = new Set();
    const centreOptions = [];
    const seenCentreKeys = new Set();
    const libTagRe = /<div[^>]*\bct="LIB_I"[^>]*>/gi;
    let lm;
    while ((lm = libTagRe.exec(dec)) !== null) {
      const tag = lm[0];
      const km = tag.match(/\bdata-itemkey="(\d{7,10})"/i);
      const vm = tag.match(/\bdata-itemvalue1="([^"]*)"/i);
      if (!km || !vm) continue;
      const gKey = km[1];
      const gName = cleanSapCellText(vm[1]);
      if ((/^0500\d{3,6}$/.test(gKey) || (/^(?:0100|5000)\d{3,6}$/.test(gKey) && /british\s*council|teaching\s*centre|egypt|\beg\b/i.test(gName))) && gName) {
        if (!seenCentreKeys.has(gKey)) {
          seenCentreKeys.add(gKey);
          centreOptions.push({ key: gKey, label: gName });
        }
        continue;
      }
      // Exclude Location / Course / Fee keys (1000xxxx, 0011xxxx, 9999xxxx)
      if (/^(?:0500|1000|0011|9999)\d*$/.test(gKey) || gKey.length < 9) continue;
      if (/^(?:EG\s+|YL\s+|AD\s+|IELTS\s+)/i.test(gName) || /Teaching\s+Centre/i.test(gName)) continue;
      if (gKey && !seenGuardianKeys.has(gKey)) {
        seenGuardianKeys.add(gKey);
        guardiansList.push({ key: gKey, name: gName || gKey });
      }
      if (!guardianComboId) {
        const beforeLib = dec.slice(Math.max(0, lm.index - 1500), lm.index);
        const libPM = Array.from(beforeLib.matchAll(/<div[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="LIB_P"/gi));
        if (libPM.length > 0) {
          const lastLibId = libPM[libPM.length - 1][1];
          guardianComboId = stepHexId(lastLibId, -1);
        }
      }
    }

    // Add collector button in Header Data (Contacts and Safeguarding)
    let addCollectorBtnId =
      findBtnByText("Add\\s+collector") ||
      findBtnByText("Add\\s*collector") ||
      (dec.match(/<[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="B"[^>]*lsdata='[^']*?["']0["']\s*:\s*["']Add\s+collector["']/i)?.[1]) ||
      (dec.match(/<span[^>]*\bid="(WD[0-9A-F]+)-caption"[^>]*>\s*Add\s+collector\s*<\/span>/i)?.[1]) ||
      (dec.match(/<[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="B"[^>]*data-hint='[^']*?ADD_COLLECTOR/i)?.[1]) ||
      null;

    // Collector Start Date & End Date inputs in Header Data (FPM_LIST_UIBB_ATS.ID_00010018 / ID_00010019)
    const findCollectorDateField = (hintPattern) => {
      const tagRe = new RegExp(`<(?:input|span)\\b[^>]*?(?:${hintPattern})[^>]*>`, "gi");
      let m;
      while ((m = tagRe.exec(dec)) !== null) {
        const tag = m[0];
        if (/\bct="I"/i.test(tag)) {
          const idM = tag.match(/\bid="(WD[0-9A-F]+)"/i);
          if (idM) return idM[1];
        }
      }
      const contRe = new RegExp(`<(?:td|span|div)\\b[^>]*?(?:${hintPattern})[^>]*>`, "gi");
      while ((m = contRe.exec(dec)) !== null) {
        if (/CPT_FPM_HEADER/i.test(m[0])) continue;
        const chunk = dec.slice(m.index, m.index + 800);
        const innerM =
          chunk.match(/<(?:input|span)\b[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="I"[^>]*>/i) ||
          chunk.match(/<(?:input|span)\b[^>]*\bct="I"[^>]*\bid="(WD[0-9A-F]+)"[^>]*>/i);
        if (innerM) return innerM[1];
      }
      return null;
    };

    let collectorStartInputId =
      findCollectorDateField("VALID_FROM_FPM_CE") ||
      findCollectorDateField("BEGDA_FPM_CE");

    let collectorEndInputId =
      findCollectorDateField("VALID_TO_FPM_CE") ||
      findCollectorDateField("ENDDA_FPM_CE");

    // Fallback: search inside contacts table rows containing "collector" for ct="I" fields
    if (!collectorStartInputId || !collectorEndInputId) {
      const colMatch = dec.match(/TYPE_FPM_CE[^>]*>\s*collector\s*</i);
      if (colMatch && colMatch.index !== undefined) {
        const chunk = dec.slice(colMatch.index, colMatch.index + 4000);
        const rowInputs = Array.from(
          chunk.matchAll(/<(?:input|span)\b[^>]*?\bid="(WD[0-9A-F]+)"[^>]*?\bct="I"[^>]*>|<(?:input|span)\b[^>]*?\bct="I"[^>]*?\bid="(WD[0-9A-F]+)"[^>]*>/gi)
        )
          .map((m) => m[1] || m[2])
          .filter(Boolean);
        if (rowInputs.length >= 2) {
          if (!collectorStartInputId) collectorStartInputId = rowInputs[0];
          if (!collectorEndInputId) collectorEndInputId = rowInputs[1];
        } else if (rowInputs.length === 1) {
          if (!collectorStartInputId) collectorStartInputId = rowInputs[0];
          if (!collectorEndInputId) collectorEndInputId = stepHexId(rowInputs[0], 2);
        }
      }
    }

    const hasOpenPopup = Boolean(dec.match(/<div[^>]*\bct="PW"[^>]*id="WDWL1"/i)) && !dec.includes('<div id="WDWL1_POP_CONT" ct="CO" lsdata=\'{}\' class=""></div>');
    const hasPackagePopup = Boolean(dec.match(/<div[^>]*\bct="PW"[^>]*id="WDWL1"/i)) && /Bundle\s*selection|Package\s*selection/i.test(dec) && !dec.includes('<div id="WDWL1_POP_CONT" ct="CO" lsdata=\'{}\' class=""></div>');

    const discovered = {
      hasOpenPopup,
      hasPackagePopup,
      centreComboId: findInputByTitle("ObjectID"),
      cancelPopupBtn: (dec.match(/<div[^>]*\bct="PW"[^>]*id="WDWL1"[\s\S]*?<div[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="B"[^>]*lsdata='[^']*?["']0["']\s*:\s*["']Cancel["']/i)?.[1]) || findBtnByText("Cancel"),
      okPopupBtn: (dec.match(/<div[^>]*\bct="PW"[^>]*lsdata='\{[^']*?"7"\s*:\s*"(WD[0-9A-F]+)"/i)?.[1]) || findBtnByText("OK") || (dec.match(/<[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="B"[^>]*lsdata='[^']*?["']0["']\s*:\s*["']OK["']/i)?.[1]) || null,
      saveBtn,
      backBtn: findBtnByText("Back"),
      settingsBtn: findBtnByText("Settings"),
      panelStackId,
      activePanelId,
      activePanelTitle,
      headerTabPanelId,
      registrationsTabPanelId,
      bookingBtnId,
      bookingPopupId,
      addReservationItemId,
      addWaitlistItemId,
      courseInputId: findSelectOptionInput("Course"),
      yearInputId: findSelectOptionInput("(?:Academic\\s*)?Year"),
      sessionInputId: findSelectOptionInput("(?:Academic\\s*)?Session"),
      locationInputId: findSelectOptionInput("Location"),
      eventTypeInputId: findSelectOptionInput("Event\\s*type"),
      academicLevelInputId: findSelectOptionInput("Academic\\s*Level"),
      classDescInputId: findSelectOptionInput("Class\\s*description"),
      searchBtnId: findBtnByText("Search"),
      scheduleTableId,
      regListTableId,
      serviceListTableId,
      hasSpacerFragment,
      regRowCount,
      tacCheckboxId,
      tacCheckboxIds: tacCheckboxIds.length > 0 ? tacCheckboxIds : null,
      uncheckedTacCheckboxIds: tacCheckboxIds.length > 0 ? uncheckedTacCheckboxIds : null,
      guardianComboId,
      addCollectorBtnId,
      collectorStartInputId,
      collectorEndInputId,
      guardiansList: guardiansList.length > 0 ? guardiansList : null,
      centreOptions: centreOptions.length > 0 ? centreOptions : null,
    };

    const result = includeDefaults ? { ...DEFAULT_REG_CONTROLS } : {};
    Object.keys(discovered).forEach((k) => {
      if (discovered[k] !== null && discovered[k] !== undefined) {
        result[k] = discovered[k];
      }
    });
    return result;
  }

  function to12HourStr(hhStr, mmStr, ssStr = "") {
    const h = parseInt(hhStr, 10);
    if (isNaN(h) || h < 0 || h > 23) return ssStr ? `${hhStr}:${mmStr}:${ssStr}` : `${hhStr}:${mmStr}`;
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 || 12;
    return ssStr ? `${h12}:${mmStr}:${ssStr} ${ampm}` : `${h12}:${mmStr} ${ampm}`;
  }

  function to24HourStr(hhStr, mmStr, meridiem, ssStr = "") {
    let h = parseInt(hhStr, 10);
    if (isNaN(h)) return `${hhStr}:${mmStr}${ssStr ? ":" + ssStr : ""}`;
    if (/pm/i.test(meridiem) && h < 12) h += 12;
    if (/am/i.test(meridiem) && h === 12) h = 0;
    const base = `${String(h).padStart(2, "0")}:${mmStr}`;
    return ssStr ? `${base}:${ssStr}` : base;
  }

  function formatClassTime24h(str) {
    if (!str) return "";
    return String(str)
      .replace(/([A-Za-z])(\d{1,2}:\d{2})/g, "$1 $2")
      .replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)\b/gi, (_, h, m, s, mer) => {
        const cleanSec = s && s !== "00" ? s : "";
        return to24HourStr(h, m, mer, cleanSec);
      })
      .replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s*[-–]\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (_, h1, m1, s1, h2, m2, s2) => {
        const left = `${h1.padStart(2, "0")}:${m1}${s1 && s1 !== "00" ? ":" + s1 : ""}`;
        const right = `${h2.padStart(2, "0")}:${m2}${s2 && s2 !== "00" ? ":" + s2 : ""}`;
        return `${left} - ${right}`;
      });
  }

  function formatClassTime12h(str) {
    if (!str) return "";
    const as24 = formatClassTime24h(str);
    return as24
      .replace(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s*[-–]\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (_, h1, m1, s1, h2, m2, s2) => {
        return `${to12HourStr(h1, m1, s1 && s1 !== "00" ? s1 : "")} - ${to12HourStr(h2, m2, s2 && s2 !== "00" ? s2 : "")}`;
      })
      .replace(/\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\b(?!\s*(?:AM|PM|am|pm))/g, (_, h1, m1, s1) => {
        return to12HourStr(h1, m1, s1 && s1 !== "00" ? s1 : "");
      });
  }

  function parseClassScheduleInfo(className, sessionText = "") {
    const raw = String(className || "");
    const sess = String(sessionText || "");
    const combined = `${raw} ${sess}`;
    const displayClassName24h = formatClassTime24h(raw);
    const displayClassName = formatClassTime12h(displayClassName24h);
    let timeRange12h = "";
    let timeRange24h = "";
    let startMinutes = 9999;
    const rangeMatch = displayClassName24h.match(/(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})/);
    if (rangeMatch) {
      timeRange12h = `${to12HourStr(rangeMatch[1], rangeMatch[2])} - ${to12HourStr(rangeMatch[3], rangeMatch[4])}`;
      timeRange24h = `${rangeMatch[1].padStart(2, "0")}:${rangeMatch[2]} - ${rangeMatch[3].padStart(2, "0")}:${rangeMatch[4]}`;
      startMinutes = parseInt(rangeMatch[1], 10) * 60 + parseInt(rangeMatch[2], 10);
    }
    const daysMatch = displayClassName24h.match(/\b((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:\/(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat))*)(?=\b|\d|\/|\s|$)/i);
    const daysText = daysMatch ? daysMatch[1] : "";
    const termMatch = combined.match(/\b(?:Term\s*|T)(\d{1,2})\b/i);
    const termText = termMatch ? `T${termMatch[1]}` : "";
    const termNum = termMatch ? parseInt(termMatch[1], 10) : 999;
    return {
      displayClassName,
      displayClassName24h,
      timeRange12h,
      timeRange24h,
      daysText,
      termText,
      termNum,
      startMinutes,
    };
  }

  const DEFAULT_VLIST_HEADER_MAP = {
    className: 0,
    startDate: 1,
    endDate: 2,
    location: 3,
    academicLevel: 4,
    year: 5,
    session: 6,
    remainCap: 7,
    optCap: 8,
    maxCap: 9,
    remainOptCap: 10,
    eventType: 11,
  };
  let lastVListHeaderMap = { ...DEFAULT_VLIST_HEADER_MAP };

  function parseSapIntCapacity(raw) {
    if (raw === null || raw === undefined) return null;
    const s = String(raw).trim();
    if (!s || s === "—" || s === "-" || /n\/?a/i.test(s)) return null;
    const withoutDec = s.replace(/[.,]\d{1,2}$/, "");
    const cleanDigits = withoutDec.replace(/[.\s]/g, "");
    const m = cleanDigits.match(/^-?\d+/);
    return m ? parseInt(m[0], 10) : null;
  }

  function extractSapCellText(cellHtml) {
    if (!cellHtml) return "";
    const noHidden = String(cellHtml).replace(/<span[^>]*class="[^"]*pseudoHidden[^"]*"[^>]*>[\s\S]*?<\/span>/gi, " ");
    const inp = noHidden.match(/<input[^>]+value="([^"]*)"/i);
    if (inp && inp[1]) return cleanSapCellText(inp[1]);
    const stripped = cleanSapCellText(noHidden.replace(/<[^>]+>/g, " "));
    if (stripped) return stripped;
    const lsM = noHidden.match(/lsdata='([^']*)'/i) || noHidden.match(/lsdata="([^"]*)"/i);
    if (lsM) {
      const capM = lsM[1].match(/"[01]":"([^"]+)"/);
      if (capM && capM[1] && !/^(?:true|false|NONE)$/i.test(capM[1])) {
        return cleanSapCellText(capM[1]);
      }
    }
    return "";
  }

  function parseVListHeaders(rawXml) {
    const unescaped = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const dec = decodeHtmlEntities(unescaped);

    const thStarts = Array.from(dec.matchAll(/<th\b[^>]*\bsubct="HC"[^>]*>/gi));
    if (thStarts.length === 0) return lastVListHeaderMap;

    let curMap = {};
    let dataIdx = 0;
    let hasVListHint = false;
    let bestMap = null;

    for (let i = 0; i < thStarts.length; i++) {
      const start = thStarts[i].index;
      const nextStart = i + 1 < thStarts.length ? thStarts[i + 1].index : dec.length;
      const closeIdx = dec.indexOf("</th>", start);
      const end = closeIdx !== -1 && closeIdx < nextStart ? closeIdx + 5 : nextStart;
      const thHtml = dec.slice(start, end);

      if (/LIST_VIEW\.(?:TAC_FPM_CE|SM_SHORT_FPM_CE|BOOKING_TYPE_FPM_CE|SMSTATUST_FPM_CE)/i.test(thHtml)) {
        curMap = {};
        dataIdx = 0;
        hasVListHint = false;
        continue;
      }
      if (/SELECTIONCOLUMN|SELECTION_TOGGLE|ARIA_ST_SCOL/i.test(thHtml)) {
        if (hasVListHint && Object.keys(curMap).length >= 4) {
          bestMap = { ...curMap };
        }
        curMap = {};
        dataIdx = 0;
        hasVListHint = false;
        continue;
      }

      if (/V_LIST\./i.test(thHtml)) hasVListHint = true;
      const lsCapM = thHtml.match(/lsdata='[^']*"1":"([^"]+)"/i);
      const capTxt = lsCapM ? lsCapM[1] : "";
      const strippedTxt = cleanSapCellText(
        thHtml
          .replace(/<span[^>]*class="[^"]*pseudoHidden[^"]*"[^>]*>[\s\S]*?<\/span>/gi, " ")
          .replace(/<[^>]+>/g, " ")
      );
      const combined = `${capTxt} ${strippedTxt} ${thHtml}`;

      if (/V_LIST\.E_STEXT|\bClass\b|Class\s*Desc/i.test(combined) && curMap.className === undefined) curMap.className = dataIdx;
      else if (/V_LIST\.EV_BEGDA|Start\s*Date|Class\s*start/i.test(combined) && curMap.startDate === undefined) curMap.startDate = dataIdx;
      else if (/V_LIST\.EV_ENDDA|End\s*Date|Class\s*end/i.test(combined) && curMap.endDate === undefined) curMap.endDate = dataIdx;
      else if (/V_LIST\.F_SHORT|\bLocation\b|\bRoom\b/i.test(combined) && curMap.location === undefined) curMap.location = dataIdx;
      else if (/V_LIST\.SM_LEVEL|Academic\s*Level|Sub[\s-]*level/i.test(combined) && curMap.academicLevel === undefined) curMap.academicLevel = dataIdx;
      else if (/V_LIST\.PERYR|Academic\s*Year|\bYear\b/i.test(combined) && curMap.year === undefined) curMap.year = dataIdx;
      else if (/V_LIST\.PERIT|Academic\s*Session|\bSession\b|\bPeriod\b/i.test(combined) && curMap.session === undefined) curMap.session = dataIdx;
      else if (/V_LIST\.CAPA_REMAIN|Remain\.\s*capacity|Free\s*Cap|Avail.*Cap|Available\s*Seats/i.test(combined) && curMap.remainCap === undefined) curMap.remainCap = dataIdx;
      else if (/V_LIST\.CAPA_OPTIMUM|Opt\.\s*capacity/i.test(combined) && curMap.optCap === undefined) curMap.optCap = dataIdx;
      else if (/V_LIST\.CAPA_MAXIMUM|Max\.\s*capacity/i.test(combined) && curMap.maxCap === undefined) curMap.maxCap = dataIdx;
      else if (/V_LIST\.REMAIN_OPT_CAPA|Remain\.?\s*Opt/i.test(combined) && curMap.remainOptCap === undefined) curMap.remainOptCap = dataIdx;
      else if (/V_LIST\.D_STEXT|Event\s*type|Event\s*Pkg/i.test(combined) && curMap.eventType === undefined) curMap.eventType = dataIdx;
      dataIdx++;
    }

    if (hasVListHint && Object.keys(curMap).length >= 4) {
      bestMap = { ...curMap };
    }
    if (bestMap) {
      lastVListHeaderMap = bestMap;
    }
    return lastVListHeaderMap;
  }

  function parseRegistrationClasses(rawXml) {
    const unescaped = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const dec = decodeHtmlEntities(unescaped);

    parseVListHeaders(dec);

    const classes = [];
    const tableId = findVListTableId(dec) || "WD0592";

    // Slice rows cleanly using top-level <tr ... rr="N"> boundaries so nested <table ct="GL"><tr>...</tr></table> NEVER truncates a row!
    const rowStarts = Array.from(dec.matchAll(/<tr\b[^>]*\brr="(\d+)"[^>]*>/gi));
    for (let rIdx = 0; rIdx < rowStarts.length; rIdx++) {
      const rr = parseInt(rowStarts[rIdx][1], 10);
      if (!rr || rr < 1) continue;
      const startPos = rowStarts[rIdx].index;
      const nextRowPos = rIdx + 1 < rowStarts.length ? rowStarts[rIdx + 1].index : dec.length;
      const tailSlice = dec.slice(startPos, nextRowPos);
      const endBoundaryM = tailSlice.match(/<\/content>|\]\]><\/content>|<tr\b[^>]*\brt="3"|<div\b[^>]*id="WD[0-9A-F]+-scroll/i);
      const rowFull = endBoundaryM ? tailSlice.slice(0, endBoundaryM.index) : tailSlice;
      const rowTag = rowStarts[rIdx][0];
      if (/LIST_VIEW\./i.test(rowTag)) continue;
      const rowHtml = rowFull.slice(rowTag.length);
      if (/LIST_VIEW\.TAC_FPM_CE|LIST_VIEW\.SM_SHORT_FPM_CE|LIST_VIEW\.BOOKING_TYPE_FPM_CE/i.test(rowHtml)) continue;

      const rowTblM = rowTag.match(/id="(WD[0-9A-F]+)-mrss-cont/i);
      const rowTableId = rowTblM ? rowTblM[1] : tableId;

      // Slice <td subct="STC"> cells using top-level STC/SC boundaries so nested <td ct="GLC"> never truncates a cell!
      const stcStarts = Array.from(rowHtml.matchAll(/<td\b[^>]*\bsubct="STC"[^>]*>/gi));
      const anyCellStarts = Array.from(rowHtml.matchAll(/<td\b[^>]*\bsubct="(?:STC|SC)"[^>]*>/gi));
      const stcCellObjs = stcStarts.map((m) => {
        const cStart = m.index;
        const nextCell = anyCellStarts.find((ac) => ac.index > cStart);
        const cEnd = nextCell ? nextCell.index : rowHtml.length;
        const cellRaw = rowHtml.slice(cStart, cEnd);
        return {
          raw: cellRaw,
          text: extractSapCellText(cellRaw),
        };
      });
      const stcCells = stcCellObjs.map((c) => c.text);

      const getField = (hintCode, colKey) => {
        const baseCode = String(hintCode || "").replace(/_EC?$/, "");
        if (baseCode) {
          const cellHintRe = new RegExp(`V_LIST\\.${baseCode}(?:_EC|_E)?(?:\\.\\d+)?\\b`, "i");
          const matchedCell = stcCellObjs.find((c) => cellHintRe.test(c.raw));
          if (matchedCell && matchedCell.text) return matchedCell.text;
        }
        const tdRe = new RegExp(`<td[^>]*V_LIST\\.${hintCode}[^>]*>([\\s\\S]*?)<\\/td>`, "i");
        const tdM = rowHtml.match(tdRe);
        if (tdM) {
          const extracted = extractSapCellText(tdM[1]);
          if (extracted && extracted !== "&nbsp;") return extracted;
        }
        const reTag = new RegExp(`V_LIST\\.${hintCode}[^>]*>([\\s\\S]*?)<\\/(?:span|div|a)`, "i");
        const mTag = rowHtml.match(reTag);
        if (mTag && mTag[1]) {
          const cleaned = cleanSapCellText(mTag[1].replace(/<[^>]+>/g, " "));
          if (cleaned && cleaned !== "&nbsp;") return cleaned;
        }
        const reInput = new RegExp(`<input[^>]+V_LIST\\.${hintCode}[^>]*value="([^"]*)"`, "i");
        const mInp = rowHtml.match(reInput);
        if (mInp && mInp[1]) return cleanSapCellText(mInp[1]);
        const reInput2 = new RegExp(`<input[^>]+value="([^"]*)"[^>]*V_LIST\\.${hintCode}`, "i");
        const mInp2 = rowHtml.match(reInput2);
        if (mInp2 && mInp2[1]) return cleanSapCellText(mInp2[1]);
        if (colKey && lastVListHeaderMap[colKey] !== undefined && stcCells[lastVListHeaderMap[colKey]]) {
          return stcCells[lastVListHeaderMap[colKey]];
        }
        return "";
      };

      const className = getField("E_STEXT_E", "className");
      if (!className) continue;

      const startDate = getField("EV_BEGDA_E", "startDate");
      const endDate = getField("EV_ENDDA_E", "endDate");
      const location = getField("F_SHORT_E", "location");
      let academicLevel = getField("SM_LEVEL_E", "academicLevel") || getField("SM_LEVEL_STEXT_E");
      const year = getField("PERYR_E", "year");
      const session = getField("PERIT_E", "session");
      const remainCapRaw =
        getField("CAPA_REMAIN_E", "remainCap") ||
        getField("REMAIN_OPT_CAPA_E", "remainOptCap") ||
        getField("FREE_CAPA_E");
      const optCapRaw = getField("CAPA_OPTIMUM_E", "optCap");
      const maxCapRaw = getField("CAPA_MAXIMUM_E", "maxCap");
      let eventType = getField("D_STEXT_E", "eventType") || getField("D_SHORT_E");

      const allCellsText = stcCells.filter(Boolean).join(" | ");
      if (!academicLevel) {
        if (/\bowls\b|\bey\s*3\b|early\s*years\s*3|pre[\s-]*school\s*2/i.test(`${className} ${allCellsText}`)) {
          academicLevel = "Owls (EY3)";
        } else if (/\bducks\b|\bey\s*2\b|early\s*years\s*2|pre[\s-]*school\s*1/i.test(`${className} ${allCellsText}`)) {
          academicLevel = "Ducks (EY2)";
        }
      }
      const lessonMatch = `${eventType} ${className} ${allCellsText}`.match(/\b(\d{1,2})\s*(?:Lessons?|L\b|Sessions?|Lectures?)/i);
      const lessonCount = lessonMatch ? parseInt(lessonMatch[1], 10) : null;
      if (!eventType && lessonCount) {
        eventType = `${lessonCount} Lessons`;
      }

      const scMatch = rowHtml.match(/<td[^>]+id="(WD[0-9A-F]+)"[^>]*subct="SC"/i) ||
        rowHtml.match(/<td[^>]+subct="SC"[^>]*id="(WD[0-9A-F]+)"/i);
      const stcMatch = rowHtml.match(/<td[^>]+id="(WD[0-9A-F]+)"[^>]*subct="STC"/i) ||
        rowHtml.match(/<td[^>]+subct="STC"[^>]*id="(WD[0-9A-F]+)"/i);
      const anyTdMatch = rowHtml.match(/<td[^>]+id="(WD[0-9A-F]+)"/i);
      const triggerCellId = (scMatch && scMatch[1]) || (stcMatch && stcMatch[1]) || (anyTdMatch && anyTdMatch[1]) || "";

      const remainCap = parseSapIntCapacity(remainCapRaw);
      const optCap = parseSapIntCapacity(optCapRaw);
      const maxCap = parseSapIntCapacity(maxCapRaw) || 0;
      const schedInfo = parseClassScheduleInfo(className, session);

      classes.push({
        rowIndex: rr,
        tableId: rowTableId,
        triggerCellId,
        className,
        displayClassName: schedInfo.displayClassName,
        displayClassName24h: schedInfo.displayClassName24h,
        timeRange12h: schedInfo.timeRange12h,
        timeRange24h: schedInfo.timeRange24h,
        daysText: schedInfo.daysText,
        termText: schedInfo.termText,
        termNum: schedInfo.termNum,
        startMinutes: schedInfo.startMinutes,
        startDate,
        endDate,
        startDateNum: parseSapDateToNum(startDate),
        endDateNum: parseSapDateToNum(endDate),
        location,
        academicLevel,
        year,
        session,
        remainCapacity: remainCap !== null ? remainCap : 0,
        remainCapacityFormatted: remainCap !== null ? String(remainCap) : "0",
        remainingCapacityNum: remainCap,
        remainingCapacity: remainCap !== null ? String(remainCap) : "—",
        optCapacity: optCap !== null ? String(optCap) : "",
        maxCapacity: maxCap,
        eventType,
        lessonCount,
        _allCellsText: allCellsText,
      });
    }

    return classes;
  }

  function parseSapMessages(rawXml) {
    const unescaped = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const dec = decodeHtmlEntities(unescaped);
    const messages = [];
    const msgRe = /ct="MSG"[^>]*lsdata='\{[^']*?"0"\s*:\s*"([^"]+)"\s*,\s*"1"\s*:\s*"([^"]+)"/gi;
    let m;
    while ((m = msgRe.exec(dec)) !== null) {
      messages.push({ type: m[1], text: cleanSapCellText(m[2]) });
    }
    return messages;
  }

  function isWaitlistBooking(b) {
    if (!b) return false;
    const t = String(b.bookingType || "").trim();
    const s = String(b.status || b.bookingStatus || "").trim();
    return /wait(?:ing)?[\s\-_]*list|\bwaitlist/i.test(t) || /wait(?:ing)?[\s\-_]*list|\bwaitlist/i.test(s);
  }

  function isPrebookedBooking(b) {
    if (!b || isWaitlistBooking(b)) return false;
    const s = String(b.status || b.bookingStatus || "").trim();
    return /prebook/i.test(s) && !/cancel/i.test(s);
  }

  function isBookedBooking(b) {
    if (!b || isWaitlistBooking(b)) return false;
    const s = String(b.status || b.bookingStatus || "").trim();
    if (/cancel/i.test(s)) return false;
    return /booked|completed|confirmed|registered|active|success/i.test(s);
  }

  function isActiveBooking(b) {
    return isPrebookedBooking(b) || isBookedBooking(b);
  }

  function extractBookingTermKey(b) {
    if (!b) return "";
    const combined = `${b.className || ""} ${b.courseDescription || ""} ${b.courseCode || ""} ${b.session || ""}`;

    // 1. Term T1..T11 / Term 1..11
    const tM = combined.match(/\b(?:Term\s*|T)(\d{1,2})\b/i);
    if (tM) {
      const yM = combined.match(/\b(20\d{2})\b/);
      const yr = yM ? yM[1] : "";
      return yr ? `${yr}-T${tM[1]}` : `T${tM[1]}`;
    }

    // 2. Adult BCE month + year (e.g. Jan 27, Nov 26, Mar 26)
    const bceM = combined.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s*(\d{2,4})\b/i);
    if (bceM) {
      const month = bceM[1].toUpperCase();
      const yr = bceM[2].length === 2 ? `20${bceM[2]}` : bceM[2];
      return `${yr}-${month}`;
    }

    // 3. Fallback to start date
    const dStr = b.start || (b.session && b.session.match(/\d{2}\.\d{2}\.\d{4}/)?.[0]);
    if (dStr) return `DATE-${dStr}`;

    return "";
  }

  function isSameTermBooking(b1, b2) {
    if (!b1 || !b2) return false;
    const k1 = extractBookingTermKey(b1);
    const k2 = extractBookingTermKey(b2);
    if (k1 && k2 && k1.toLowerCase() === k2.toLowerCase()) return true;

    if (b1.start && b2.start && b1.start === b2.start) return true;
    if (b1.className && b2.className && b1.className.trim().toLowerCase() === b2.className.trim().toLowerCase()) return true;

    return false;
  }

  function isTermAlreadyBooked(cancelledBooking, allBookings) {
    if (!cancelledBooking || !Array.isArray(allBookings)) return false;
    return allBookings.some((other) => {
      if (other === cancelledBooking) return false;
      const isCon = /ylcon|adcon|consultation|placement|assessment/i.test(
        `${other.courseCode || ""} ${other.courseDescription || ""} ${other.className || ""}`
      );
      if (isCon) return false;
      if (isActiveBooking(other) && isSameTermBooking(cancelledBooking, other)) {
        return true;
      }
      return false;
    });
  }

  const AGENT_RESERVATIONS_STORAGE_KEY = "sap_hub_my_reservations";
  const MAX_REBOOK_AGE_DAYS = 21;

  function normClassKeyForRebook(s) {
    return String(s || "")
      .replace(/(\d{1,2}):(\d{2})\s*(am|pm)/gi, (_, h, m, mer) => {
        let hr = parseInt(h, 10);
        if (/pm/i.test(mer) && hr < 12) hr += 12;
        if (/am/i.test(mer) && hr === 12) hr = 0;
        return `${String(hr).padStart(2, "0")}:${m}`;
      })
      .replace(/\.{2,}$|…$/, "")
      .replace(/[\s\-_/–—\(\):]+/g, "")
      .toLowerCase();
  }

  function getBookingRebookKey(b) {
    if (!b) return "";
    return `${normClassKeyForRebook(b.className || b.courseDescription || b.courseCode)}|${extractBookingTermKey(b)}|${String(b.bookingDate || "").trim()}|${String(b.bookingTime || "").trim()}`;
  }

  function recordAgentReservationBatch(studentId, bookedItems, nowTs = Date.now()) {
    const cleanId = String(studentId || "").replace(/\D/g, "").padStart(10, "0");
    if (!cleanId || cleanId === "0000000000") return;
    const list = (Array.isArray(bookedItems) ? bookedItems : [bookedItems]).filter(Boolean);
    if (list.length === 0) return;

    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(AGENT_RESERVATIONS_STORAGE_KEY) : null;
      const store = raw ? JSON.parse(raw) : {};
      const cutoff = nowTs - 35 * 24 * 60 * 60 * 1000;
      Object.keys(store).forEach((k) => {
        if (!store[k] || !store[k].bookedAtMs || store[k].bookedAtMs < cutoff) {
          delete store[k];
        }
      });

      const d = new Date(nowTs);
      const bookedDateNum = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
      store[cleanId] = {
        studentId: cleanId,
        bookedAtMs: nowTs,
        bookedDateNum,
        classes: list.map((c) => ({
          className: c.className || c.courseDescription || "",
          normName: normClassKeyForRebook(c.className || c.courseDescription || ""),
          termKey: extractBookingTermKey(c),
          courseCode: c._courseCode || c.courseCode || "",
          startDate: c.startDate || c.start || "",
          endDate: c.endDate || c.end || "",
        })),
      };

      if (typeof localStorage !== "undefined") {
        localStorage.setItem(AGENT_RESERVATIONS_STORAGE_KEY, JSON.stringify(store));
      }
    } catch (_) {}
  }

  function getAgentReservationBatch(studentId) {
    const cleanId = String(studentId || "").replace(/\D/g, "").padStart(10, "0");
    if (!cleanId || cleanId === "0000000000") return null;
    try {
      if (typeof localStorage === "undefined") return null;
      const raw = localStorage.getItem(AGENT_RESERVATIONS_STORAGE_KEY);
      if (!raw) return null;
      const store = JSON.parse(raw);
      return store && store[cleanId] ? store[cleanId] : null;
    } catch (_) {
      return null;
    }
  }

  function parseFlexDateObj(dStr) {
    if (!dStr) return null;
    const str = String(dStr).trim();
    const mDmy = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (mDmy) {
      const dt = new Date(parseInt(mDmy[3], 10), parseInt(mDmy[2], 10) - 1, parseInt(mDmy[1], 10));
      return isNaN(dt.getTime()) ? null : dt;
    }
    const mIso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (mIso) {
      const dt = new Date(parseInt(mIso[1], 10), parseInt(mIso[2], 10) - 1, parseInt(mIso[3], 10));
      return isNaN(dt.getTime()) ? null : dt;
    }
    const ms = Date.parse(str);
    return isNaN(ms) ? null : new Date(ms);
  }

  function toDateNumFromObj(dt) {
    if (!dt || isNaN(dt.getTime())) return 0;
    return dt.getFullYear() * 10000 + (dt.getMonth() + 1) * 100 + dt.getDate();
  }

  function parseBookingTimeMinutes(tStr) {
    if (!tStr) return -1;
    const m = String(tStr).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return -1;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function extractBookingStartEndDates(b) {
    const sessDates = String((b && b.session) || "").match(/(\d{2}\.\d{2}\.\d{4})\s+(\d{2}\.\d{2}\.\d{4})/);
    const startRaw = (b && (b.actualStartDate || b.start || b.startDate)) || (sessDates ? sessDates[1] : "");
    const endRaw = (b && (b.actualEndDate || b.end || b.endDate)) || (sessDates ? sessDates[2] : "");
    const startObj = parseFlexDateObj(startRaw);
    const endObj = parseFlexDateObj(endRaw);
    return {
      startNum: toDateNumFromObj(startObj),
      endNum: toDateNumFromObj(endObj),
      startObj,
      endObj,
    };
  }

  function extractBegRank(b) {
    const txt = `${(b && b.className) || ""} ${(b && b.courseDescription) || ""} ${(b && b.courseCode) || ""}`;
    const m = txt.match(/\bBeg(?:inner)?\s*([A-E])\b/i);
    if (m) return m[1].toUpperCase().charCodeAt(0) - 64; // A=1..E=5
    if (/\bBCE\b|British\s+Council\s+English/i.test(txt)) return 10;
    return 0;
  }

  /**
   * Finds ONLY the latest valid 24h auto-cancelled reservation batch eligible for Re-book:
   * 1. Never returns old cancelled bookings if the student attended / completed / booked ANY course on or after them.
   * 2. Never returns past/expired classes (endDate < today) or stale historical cancellations (> 21 days old).
   * 3. Never returns anything if the student already has active Prebooked reservations awaiting payment.
   * 4. Returns ONLY the single latest reservation batch (e.g. the exact 2 or 3 terms booked together by the advisor),
   *    prioritizing exact SAP HUB reservation tracking (`localStorage`) when available!
   */
  function findRecentCancelledBookings(bookings = [], studentId = "", nowRef = null) {
    const empty = {
      allCancelled: [],
      latestBatch: [],
      rebookableKeys: new Set(),
      latestDate: null,
      matchedAgentRecord: false,
      count: 0,
    };
    if (!Array.isArray(bookings) || bookings.length === 0) return empty;

    const now = nowRef instanceof Date ? nowRef : new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayNum = toDateNumFromObj(todayStart);

    const isConsultation = (b) =>
      /ylcon|adcon|consultation|placement|\bpt\b|assessment/i.test(
        `${b.courseCode || ""} ${b.courseDescription || ""} ${b.className || ""}`
      );

    const isCancelled = (b) =>
      /(?:booking\s*)?cancel/i.test(String(b.status || "")) ||
      /(?:booking\s*)?cancel/i.test(String(b.bookingStatus || ""));

    // If student already has an active Prebooked course waiting for payment, don't suggest rebooking cancelled rows
    const hasAnyPrebooked = bookings.some((b) => !isConsultation(b) && isPrebookedBooking(b));
    if (hasAnyPrebooked) return empty;

    // Collect all attended / completed / confirmed active courses to block any older cancelled booking before them!
    const extractTermSeq = (b) => {
      const txt = `${(b && b.className) || ""} ${(b && b.courseDescription) || ""} ${(b && b.session) || ""}`;
      const tm = txt.match(/\b(?:Term\s*|T)(\d{1,2})\b/i);
      if (!tm) return 0;
      const ym = txt.match(/\b(20\d{2})\b/);
      const yr = ym ? parseInt(ym[1], 10) : new Date().getFullYear();
      return yr * 100 + parseInt(tm[1], 10);
    };

    let latestAttendedOrBookedDateNum = 0;
    let latestAttendedOrBookedMins = -1;
    let latestAttendedCourseEndNum = 0;
    let highestAttendedOrBookedTermSeq = 0;
    let highestCompletedOrActiveBegRank = 0;

    bookings.forEach((b) => {
      if (!b || isConsultation(b) || isCancelled(b)) return;
      if (!isActiveBooking(b)) return;

      const bDateObj = parseFlexDateObj(b.bookingDate);
      const bDateNum = toDateNumFromObj(bDateObj);
      const bMins = parseBookingTimeMinutes(b.bookingTime);
      if (bDateNum > latestAttendedOrBookedDateNum) {
        latestAttendedOrBookedDateNum = bDateNum;
        latestAttendedOrBookedMins = bMins;
      } else if (bDateNum > 0 && bDateNum === latestAttendedOrBookedDateNum && bMins > latestAttendedOrBookedMins) {
        latestAttendedOrBookedMins = bMins;
      }

      const { endNum } = extractBookingStartEndDates(b);
      if (isBookedBooking(b)) {
        if (endNum > latestAttendedCourseEndNum) latestAttendedCourseEndNum = endNum;
        const tSeq = extractTermSeq(b);
        if (tSeq > highestAttendedOrBookedTermSeq) highestAttendedOrBookedTermSeq = tSeq;
        const rk = extractBegRank(b);
        if (rk > 0 && rk <= 5 && rk > highestCompletedOrActiveBegRank) {
          highestCompletedOrActiveBegRank = rk;
        }
      }
    });

    // Step 1: Filter cancelled courses strictly to non-obsolete, non-superseded, recent reservations
    const rawCandidates = bookings.filter((b) => {
      if (!b || !isCancelled(b) || isConsultation(b)) return false;
      // Exclude explicit waiting list cancellations if marked
      if (isWaitlistBooking(b)) return false;
      // Exclude if same term/class is already actively booked
      if (isTermAlreadyBooked(b, bookings)) return false;

      const { startNum, endNum } = extractBookingStartEndDates(b);
      // Class cannot already be finished in the past!
      if (endNum > 0 && endNum < todayNum) return false;
      if (endNum === 0 && startNum > 0 && startNum < todayNum - 30) return false;

      // If student already attended/booked a newer academic period or higher term/level -> obsolete!
      if (endNum > 0 && latestAttendedCourseEndNum > 0 && endNum < latestAttendedCourseEndNum) return false;
      const candTermSeq = extractTermSeq(b);
      if (candTermSeq > 0 && highestAttendedOrBookedTermSeq > 0 && candTermSeq <= highestAttendedOrBookedTermSeq) return false;

      // If student already passed/booked this Beginner sub-level (or higher) -> obsolete!
      const cRank = extractBegRank(b);
      if (cRank > 0 && cRank <= 5 && highestCompletedOrActiveBegRank >= cRank) return false;

      const cDateObj = parseFlexDateObj(b.bookingDate);
      const cDateNum = toDateNumFromObj(cDateObj);
      const cMins = parseBookingTimeMinutes(b.bookingTime);

      if (cDateObj && cDateNum > 0) {
        // Must be booked within MAX_REBOOK_AGE_DAYS (21 days) — not an old cancellation from months ago!
        const ageDays = Math.floor((todayStart.getTime() - cDateObj.getTime()) / (1000 * 60 * 60 * 24));
        if (ageDays > MAX_REBOOK_AGE_DAYS) return false;

        // Must NOT be older than an attended / active course booking!
        if (latestAttendedOrBookedDateNum > 0) {
          if (cDateNum < latestAttendedOrBookedDateNum) return false;
          if (
            cDateNum === latestAttendedOrBookedDateNum &&
            latestAttendedOrBookedMins >= 0 &&
            cMins >= 0 &&
            cMins + 2 < latestAttendedOrBookedMins
          ) {
            return false;
          }
        }
      }

      return true;
    });

    if (rawCandidates.length === 0) return empty;

    // Step 2: Check if SAP HUB recorded the exact reservation batch booked by this advisor for this student!
    const agentRecord = studentId ? getAgentReservationBatch(studentId) : null;
    if (agentRecord && Array.isArray(agentRecord.classes) && agentRecord.classes.length > 0) {
      const recAgeDays = (now.getTime() - (agentRecord.bookedAtMs || 0)) / (1000 * 60 * 60 * 24);
      const notSupersededByNewerActive =
        latestAttendedOrBookedDateNum === 0 || (agentRecord.bookedDateNum || 0) >= latestAttendedOrBookedDateNum;

      if (recAgeDays <= MAX_REBOOK_AGE_DAYS && notSupersededByNewerActive) {
        const matchedRows = [];
        const usedIndices = new Set();

        agentRecord.classes.forEach((savedCls) => {
          const hitIdx = rawCandidates.findIndex((cand, idx) => {
            if (usedIndices.has(idx)) return false;
            const candNorm = normClassKeyForRebook(cand.className || cand.courseDescription || "");
            const candTerm = extractBookingTermKey(cand);
            const nameMatch =
              candNorm &&
              savedCls.normName &&
              (candNorm === savedCls.normName || candNorm.startsWith(savedCls.normName) || savedCls.normName.startsWith(candNorm));
            if (nameMatch) return true;
            return Boolean(candTerm && savedCls.termKey && candTerm === savedCls.termKey && candNorm && savedCls.normName && candNorm.slice(0, 8) === savedCls.normName.slice(0, 8));
          });
          if (hitIdx >= 0) {
            usedIndices.add(hitIdx);
            matchedRows.push(rawCandidates[hitIdx]);
          }
        });

        if (matchedRows.length > 0) {
          const keys = new Set(matchedRows.map(getBookingRebookKey));
          const latestDate = matchedRows.find((r) => r.bookingDate)?.bookingDate || "";
          return {
            allCancelled: matchedRows,
            latestBatch: matchedRows,
            rebookableKeys: keys,
            latestDate,
            matchedAgentRecord: true,
            count: matchedRows.length,
          };
        }
      }
    }

    // Step 3: Smart SAP Booking History Batch Detection (exact latest booking session ONLY!)
    // Require at least one dated recent reservation row so ancient undated migrated rows never trigger false rebooks
    const datedCandidates = rawCandidates.filter((b) => toDateNumFromObj(parseFlexDateObj(b.bookingDate)) > 0);
    if (datedCandidates.length === 0) return empty;

    datedCandidates.sort((a, b) => {
      const da = toDateNumFromObj(parseFlexDateObj(a.bookingDate));
      const db = toDateNumFromObj(parseFlexDateObj(b.bookingDate));
      if (db !== da) return db - da;
      return parseBookingTimeMinutes(b.bookingTime) - parseBookingTimeMinutes(a.bookingTime);
    });

    const newest = datedCandidates[0];
    const newestDateNum = toDateNumFromObj(parseFlexDateObj(newest.bookingDate));
    const newestMins = parseBookingTimeMinutes(newest.bookingTime);

    // Keep ONLY rows booked on the EXACT same latest date, within 20 minutes of the newest bookingTime!
    let batch = datedCandidates.filter((b) => {
      const bDateNum = toDateNumFromObj(parseFlexDateObj(b.bookingDate));
      if (bDateNum !== newestDateNum) return false;
      const bMins = parseBookingTimeMinutes(b.bookingTime);
      if (newestMins >= 0 && bMins >= 0) {
        return Math.abs(newestMins - bMins) <= 20;
      }
      return true;
    });

    // Also include undated sibling rows ONLY if they belong to the exact same course+centre multi-row SAP registration
    const undatedSiblings = rawCandidates.filter((b) => {
      if (toDateNumFromObj(parseFlexDateObj(b.bookingDate)) > 0) return false;
      return batch.some(
        (ref) =>
          ref.courseCode &&
          b.courseCode === ref.courseCode &&
          String(b.teachingCentre || "").toLowerCase() === String(ref.teachingCentre || "").toLowerCase()
      );
    });
    batch = [...batch, ...undatedSiblings];

    // Deduplicate by termKey so if an advisor switched schedules within 20 mins, ONLY the newest slot per term is kept!
    const dedupedBatch = [];
    const seenTerms = new Set();
    batch.forEach((b) => {
      const tKey = extractBookingTermKey(b) || normClassKeyForRebook(b.className || b.courseDescription);
      if (tKey && seenTerms.has(tKey)) return;
      if (tKey) seenTerms.add(tKey);
      dedupedBatch.push(b);
    });

    // Sort batch chronologically by term / startDate (e.g. T2 -> T3 -> T4)
    dedupedBatch.sort((a, b) => {
      const da = extractBookingStartEndDates(a).startNum || 99999999;
      const db = extractBookingStartEndDates(b).startNum || 99999999;
      if (da !== db) return da - db;
      return String(a.className || "").localeCompare(String(b.className || ""));
    });

    const rebookableKeys = new Set(dedupedBatch.map(getBookingRebookKey));
    return {
      allCancelled: dedupedBatch,
      latestBatch: dedupedBatch,
      rebookableKeys,
      latestDate: newest.bookingDate || "",
      matchedAgentRecord: false,
      count: dedupedBatch.length,
    };
  }

  function cancelledBookingToClassItem(b, centres = TEACHING_CENTRES) {
    if (!b) return null;
    const centresList = Array.isArray(centres) && centres.length > 0 ? centres : TEACHING_CENTRES;

    const allText = String(`${b.className || ""} ${b.courseCode || ""} ${b.teachingCentre || ""}`);
    let centre = null;
    if (/\b(BSA|ALX|Alexandria)\b/i.test(allText)) {
      if (/\bKLS\b/i.test(allText)) {
        centre = centresList.find((c) => c.code === "KLS");
      } else {
        centre = centresList.find((c) => c.code === "ALX");
      }
    } else if (/\b(AGU|Agouza)\b/i.test(allText)) {
      centre = centresList.find((c) => c.code === "AGU");
    } else if (/\b(CTS|City\s*Stars)\b/i.test(allText)) {
      centre = centresList.find((c) => c.code === "CTS");
    } else if (/\b(OCT|October|6th)\b/i.test(allText)) {
      centre = centresList.find((c) => c.code === "OCT");
    } else if (/\b(HEL|Heliopolis)\b/i.test(allText)) {
      centre = centresList.find((c) => c.code === "HEL");
    } else if (/\b(AIS|New\s*Cairo)\b/i.test(allText)) {
      centre = centresList.find((c) => c.code === "AIS");
    }

    if (!centre) {
      const tcStr = String(b.teachingCentre || "").toLowerCase();
      centre = centresList.find(
        (c) =>
          (c.shortName && tcStr.includes(c.shortName.toLowerCase())) ||
          (c.code && tcStr.includes(c.code.toLowerCase())) ||
          (c.name && tcStr.includes(c.name.toLowerCase()))
      );
    }

    if (!centre) {
      centre = centresList[0];
    }

    let rawCourse = String(b.courseCode || "").trim().replace(/^EG\s+/i, "");
    if (!rawCourse || rawCourse === "—" || rawCourse.length < 3) {
      const cls = String(b.className || "");
      const desc = String(b.courseDescription || "");
      if (/LTWT|Timmy|Ducks|Owls|\bEY[1-3]?\b|Early Years/i.test(cls) || /LTWT|Timmy|Ducks|Owls|Early Years/i.test(desc)) rawCourse = `${centre.code}-LTWT`;
      else if (/PriPlus1|\bPP1\b/i.test(cls) || /Primary Plus 1/i.test(desc)) rawCourse = `${centre.code}-PP1`;
      else if (/PriPlus2|\bPP2\b/i.test(cls) || /Primary Plus 2/i.test(desc)) rawCourse = `${centre.code}-PP2`;
      else if (/PriPlus3|\bPP3\b/i.test(cls) || /Primary Plus 3/i.test(desc)) rawCourse = `${centre.code}-PP3`;
      else if (/PriPlus4|\bPP4\b/i.test(cls) || /Primary Plus 4/i.test(desc)) rawCourse = `${centre.code}-PP4`;
      else if (/PriPlus5|\bPP5\b/i.test(cls) || /Primary Plus 5/i.test(desc)) rawCourse = `${centre.code}-PP5`;
      else if (/PriPlus6|\bPP6\b/i.test(cls) || /Primary Plus 6/i.test(desc)) rawCourse = `${centre.code}-PP6`;
      else if (/StarterA|\bPStA\b/i.test(cls) || /Primary Starter A/i.test(desc)) rawCourse = `${centre.code}-PStA`;
      else if (/StarterB|\bPStB\b/i.test(cls) || /Primary Starter B/i.test(desc)) rawCourse = `${centre.code}-PStB`;
      else if (/SecPlus A1|\bSA1\b/i.test(cls) || /Secondary Plus A1/i.test(desc)) rawCourse = `${centre.code}-SA1`;
      else if (/SecPlus A2|\bSA2\b/i.test(cls) || /Secondary Plus A2/i.test(desc)) rawCourse = `${centre.code}-SA2`;
      else if (/SecPlus B1\.1|\bSB1\.1\b/i.test(cls) || /Secondary Plus B1\.1/i.test(desc)) rawCourse = `${centre.code}-SB1.1`;
      else if (/SecPlus B1\.2|\bSB1\.2\b/i.test(cls) || /Secondary Plus B1\.2/i.test(desc)) rawCourse = `${centre.code}-SB1.2`;
      else if (/SecPlus B2\.1|\bSB2\.1\b/i.test(cls) || /Secondary Plus B2\.1/i.test(desc)) rawCourse = `${centre.code}-SB2.1`;
      else if (/SecPlus B2\.2|\bSB2\.2\b/i.test(cls) || /Secondary Plus B2\.2/i.test(desc)) rawCourse = `${centre.code}-SB2.2`;
      else if (/SecPlus C1|\bSC1\.1\b/i.test(cls) || /Secondary Plus C1/i.test(desc)) rawCourse = `${centre.code}-SC1.1`;
      else if (/USA1\b|USecPlus\s*A1|Upper Secondary Plus A1/i.test(cls) || /Upper Secondary Plus A1/i.test(desc)) rawCourse = `${centre.code}-USA1`;
      else if (/USA2\b|USecPlus\s*A2|Upper Secondary Plus A2/i.test(cls) || /Upper Secondary Plus A2/i.test(desc)) rawCourse = `${centre.code}-USA2`;
      else if (/USB1\.1\b|USecPlus\s*B1\.1/i.test(cls) || /Upper Secondary Plus B1\.1/i.test(desc)) rawCourse = `${centre.code}-USB1.1`;
      else if (/USB1\.2\b|USecPlus\s*B1\.2/i.test(cls) || /Upper Secondary Plus B1\.2/i.test(desc)) rawCourse = `${centre.code}-USB1.2`;
      else if (/USB2\.1\b|USecPlus\s*B2\.1/i.test(cls) || /Upper Secondary Plus B2\.1/i.test(desc)) rawCourse = `${centre.code}-USB2.1`;
      else if (/USB2\.2\b|USecPlus\s*B2\.2/i.test(cls) || /Upper Secondary Plus B2\.2/i.test(desc)) rawCourse = `${centre.code}-USB2.2`;
      else if (/USC1\b|USecPlus\s*C1/i.test(cls) || /Upper Secondary Plus C1/i.test(desc)) rawCourse = `${centre.code}-USC1`;
      else if (/AD Beg|Beginner|\bBeg\s+[A-D]\b/i.test(cls) || /Beginner/i.test(desc)) rawCourse = `${centre.code}-AD Beg`;
      else if (/British Council English|\bBCE\b/i.test(cls) || /British Council English/i.test(desc)) rawCourse = `${centre.code}-BCE`;
      else rawCourse = `${centre.code}-BCE`;
    }

    const dateM = String(b.session || "").match(/(\d{2}\.\d{2}\.\d{4})\s+(\d{2}\.\d{2}\.\d{4})/);
    const startDate = dateM ? dateM[1] : (b.start || b.startDate || "");
    const endDate = dateM ? dateM[2] : (b.end || b.endDate || "");

    const yearMatch = String(`${b.session || ""} ${startDate} ${b.className || ""}`).match(/\b(20\d{2})\b/);
    const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());

    const schedInfo = parseClassScheduleInfo(b.className || "", b.session || "");

    return {
      className: b.className || b.courseDescription || rawCourse,
      displayClassName: schedInfo.displayClassName || b.className,
      displayClassName24h: schedInfo.displayClassName24h || b.className,
      timeRange12h: schedInfo.timeRange12h,
      timeRange24h: schedInfo.timeRange24h,
      daysText: schedInfo.daysText,
      termText: schedInfo.termText,
      termNum: schedInfo.termNum,
      startDate,
      endDate,
      startDateNum: parseSapDateToNum(startDate),
      endDateNum: parseSapDateToNum(endDate),
      year,
      session: b.session || "",
      location: centre.name,
      _centreKey: centre.key,
      _centreName: centre.shortName,
      _courseCode: rawCourse,
      originalBooking: b,
    };
  }

  function stripSapPlaceholderText(val) {
    if (!val) return "";
    let s = cleanSapCellText(val);
    if (!s) return "";
    // Remove SAP Web Dynpro trailing screen-reader field descriptions & "Empty" markers
    s = s
      .replace(/\s*\bEmpty$/i, "")
      .trim()
      .replace(
        /\s*(?:Object abbr\.|Academic Session \(Desc\.\)|Academic Year|Start Date|End Date|CancDate|Date in Format YYYYMMDD|User Name|Amount|Crcy|Canc\.\s*Reason \(Desc\.\)|Attended Status|Origin module booking|Booking Status|Installment plan type ID)\s*$/i,
        ""
      )
      .trim();
    if (!s || /^0000$/i.test(s) || /^00:00:00$/i.test(s) || /^empty$/i.test(s)) return "";
    return s;
  }

  function formatSapAmount(raw, currency = "") {
    if (raw === null || raw === undefined) return "";
    let s = cleanSapCellText(String(raw)).replace(/(?:Amount)\s*$/i, "").trim();
    if (!s || /^empty$/i.test(s)) return "";
    let neg = false;
    if (s.endsWith("-")) {
      neg = true;
      s = s.slice(0, -1).trim();
    } else if (s.startsWith("-")) {
      neg = true;
      s = s.slice(1).trim();
    }
    const curM = s.match(/\s+([A-Z]{3})$/);
    if (curM && !currency) {
      currency = curM[1];
      s = s.slice(0, curM.index).trim();
    }
    if (!/\d/.test(s)) return s;

    let normalized = s.replace(/\s+/g, "");
    if (/^\d{1,3}(?:\.\d{3})*,\d+$/.test(normalized) || (/,\d{1,2}$/.test(normalized) && !/\.\d{1,2}$/.test(normalized))) {
      // SAP European decimal format: e.g. 3.850,00 or 250,50 or 0,00
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(normalized)) {
      normalized = normalized.replace(/,/g, "");
    } else {
      normalized = normalized.replace(/,/g, ".");
    }

    const num = parseFloat(normalized);
    if (isNaN(num)) return String(raw);
    const absNum = Math.abs(num);
    const hasCents = Math.round(absNum * 100) % 100 !== 0;
    const fmt = absNum.toLocaleString("en-US", {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: hasCents ? 2 : 0,
    });
    const signed = absNum === 0 ? "0" : (neg ? `-${fmt}` : fmt);
    return currency ? `${signed} ${currency}` : signed;
  }

  function readInputOrLsdataValue(inp) {
    if (!inp) return "";
    if (inp.type === "checkbox") return inp.checked ? "Yes" : "No";
    let v = inp.value || (inp.getAttribute && inp.getAttribute("value")) || "";
    if (!v && inp.getAttribute) {
      const ls = inp.getAttribute("lsdata") || "";
      const mVal = ls.match(/["'](?:value|1|0)["']\s*:\s*["']([^"']+)["']/i);
      if (mVal && mVal[1] && !/^(?:STANDARD|NONE|TRUE|FALSE)$/i.test(mVal[1])) {
        v = mVal[1];
      }
    }
    return stripSapPlaceholderText(v);
  }

  function extractSapNodeValue(el) {
    if (!el) return "";
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      return readInputOrLsdataValue(el);
    }
    const role = (el.getAttribute && el.getAttribute("role")) || "";
    const ct = (el.getAttribute && el.getAttribute("ct")) || "";
    if (role === "checkbox" || ct === "C" || ct === "CBX") {
      const aria = el.getAttribute("aria-checked");
      if (aria === "true") return "Yes";
      if (aria === "false") return "No";
    }
    const innerInputs = el.querySelectorAll ? Array.from(el.querySelectorAll("input, textarea")) : [];
    if (innerInputs.length > 0) {
      if (innerInputs.length === 1 && innerInputs[0].type === "checkbox") {
        return innerInputs[0].checked ? "Yes" : "No";
      }
      const vals = innerInputs.map((inp) => readInputOrLsdataValue(inp)).filter(Boolean);
      return vals.join(" ");
    }
    // Clone and strip SAP hidden accessibility / screen-reader helper spans before reading textContent.
    // Note: Keep `.urAccessKey` intact because SAP puts the first letter of labels (e.g. `<span class="urAccessKey">D</span>ate`) inside it.
    const clone = el.cloneNode ? el.cloneNode(true) : el;
    if (clone.querySelectorAll) {
      clone
        .querySelectorAll(
          '.lsHd, .urTxtHlp, .urHlp, .lsField--aria, [class*="pseudoHidden"], [id$="-ariadescription"], [id$="-ariatutor"], [aria-hidden="true"], [style*="display:none"], [style*="display: none"], [style*="visibility:hidden"], [id$="-lbl"], [id$="-aria"], [class*="ScreenReader"]'
        )
        .forEach((n) => n.remove());
    }
    const cleanTxt = stripSapPlaceholderText(clone.textContent || "");
    if (cleanTxt) return cleanTxt;
    if (ct === "CB" && el.getAttribute) {
      const ls = el.getAttribute("lsdata") || "";
      const mVal = ls.match(/["'](?:5|value)["']\s*:\s*["']([^"']+)["']/i);
      if (mVal && mVal[1]) return stripSapPlaceholderText(mVal[1]);
    }
    return "";
  }

  function ensureDomRoot(vdomOrHtml) {
    if (vdomOrHtml && typeof vdomOrHtml === "object" && typeof vdomOrHtml.querySelectorAll === "function") {
      return vdomOrHtml;
    }
    const unescaped = String(vdomOrHtml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const dec = decodeHtmlEntities(unescaped);
    const div = document.createElement("div");
    if (global.SAPClient && global.SAPClient.applySapDeltaUpdates) {
      global.SAPClient.applySapDeltaUpdates(dec, div);
    } else {
      div.innerHTML = dec;
    }
    return div;
  }

  function parseExistingRegistrationsList(vdomOrHtml) {
    const root = ensureDomRoot(vdomOrHtml);
    let tableId = null;

    const allTables = Array.from(root.querySelectorAll("table"));
    const isServiceTableHtml = (id, hint, htmlStr, txt) =>
      /ID_00010020/i.test(hint) ||
      /ID_00010020|SERVICE_FPM_CE|DISCOUNT_FEE/i.test(htmlStr) ||
      (/Service\s+description/i.test(txt) && /Discounted\s+fee/i.test(txt));

    const isVListHtml = (id, hint, htmlStr) =>
      /V_LIST/i.test(id) || /V_LIST/i.test(hint) || /V_LIST\.(?:DYNAMIC_TABLE|E_STEXT_E)/i.test(htmlStr);

    // 1. Collect header columns per table base ID (e.g. WD5A-mrss-hdr-none-content -> WD5A)
    const headersByBaseId = {};
    allTables.forEach((tbl) => {
      const id = tbl.getAttribute("id") || "";
      const hint = tbl.getAttribute("data-hint") || "";
      const htmlStr = tbl.innerHTML || "";
      const txt = tbl.textContent || "";
      if (isVListHtml(id, hint, htmlStr) || isServiceTableHtml(id, hint, htmlStr, txt)) return;
      const ths = Array.from(tbl.querySelectorAll('th, [role="columnheader"]'))
        .map((th) => cleanSapCellText(th.textContent || "").toLowerCase())
        .filter(Boolean);
      if (ths.length >= 4 && /booking\s*status|course\/consultation|start\s*date/i.test(ths.join(" "))) {
        const baseM = id.match(/^(WD[0-9A-F]+)/i);
        if (baseM) {
          headersByBaseId[baseM[1]] = ths;
          if (!tableId) tableId = baseM[1];
        }
      }
    });

    // 2. Collect Registrations LIST_VIEW tables (ID_00010018, SM_SHORT_FPM_CE, EVENT_FPM_CE; strictly exclude V_LIST and Fee table ID_00010020)
    const regTables = [];
    const seenRegTables = new Set();
    const addRegTable = (tbl) => {
      if (!tbl || seenRegTables.has(tbl)) return;
      const id = tbl.getAttribute("id") || "";
      const hint = tbl.getAttribute("data-hint") || "";
      const htmlStr = tbl.innerHTML || "";
      const txt = tbl.textContent || "";
      if (isVListHtml(id, hint, htmlStr) || isServiceTableHtml(id, hint, htmlStr, txt)) return;
      seenRegTables.add(tbl);
      regTables.push(tbl);
    };

    allTables.forEach((tbl) => {
      const id = tbl.getAttribute("id") || "";
      const hint = tbl.getAttribute("data-hint") || "";
      const htmlStr = tbl.innerHTML || "";
      const txt = tbl.textContent || "";
      if (isVListHtml(id, hint, htmlStr) || isServiceTableHtml(id, hint, htmlStr, txt)) return;
      if (
        /ID_00010018/i.test(hint) ||
        /ID_00010018|SM_SHORT_FPM_CE|EVENT_FPM_CE|SMSTATUS_FPM_CE/i.test(htmlStr) ||
        /Booking\s+Status/i.test(txt) ||
        /Course\/Consultation/i.test(txt)
      ) {
        addRegTable(tbl);
        const baseM = id.match(/^(WD[0-9A-F]+)/i);
        if (baseM) {
          const base = baseM[1];
          addRegTable(root.querySelector(`[id="${CSS.escape(`${base}-mrss-cont-none-content`)}"]`));
          addRegTable(root.querySelector(`[id="${CSS.escape(`${base}-mrss-cont-left-content`)}"]`));
        }
      }
    });

    // 3. Map SapTableCS left-pane selector rows (<tbody hpm="left"> / -mrss-cont-left-Row-k) -> triggerCellId & selected
    const leftMetaByKey = {};
    const collectLeftMeta = (scopeRoot) => {
      Array.from(scopeRoot.querySelectorAll('tr[id*="-mrss-cont-left-Row-"], tbody[hpm="left"] tr[rr]')).forEach((tr) => {
        const outerHtml = tr.outerHTML || "";
        if (/V_LIST/i.test(outerHtml)) return;
        const trId = tr.getAttribute("id") || "";
        const idTblM = trId.match(/^(WD[0-9A-F]+)/i);
        const tblId = idTblM ? idTblM[1] : "";
        const ownsId = (tr.getAttribute("aria-owns") || "").trim();
        const rrAttr = tr.getAttribute("rr");
        const idRowM = trId.match(/-mrss-cont-left-Row-(\d+)$/i);
        const rr = rrAttr !== null ? parseInt(rrAttr, 10) : (idRowM ? parseInt(idRowM[1], 10) + 1 : 0);

        const scCell = tr.querySelector('td[subct="SC"], td[subct="STC"], td[id^="WD"]');
        const triggerCellId = scCell ? scCell.getAttribute("id") || "" : "";
        const rowCls = `${tr.getAttribute("class") || ""} ${scCell ? scCell.getAttribute("class") || "" : ""} ${outerHtml}`;
        const ariaSel = tr.getAttribute("aria-selected") === "true" || (scCell && scCell.getAttribute("aria-selected") === "true");
        const sstSel = tr.getAttribute("sst") === "2" || (scCell && scCell.getAttribute("sst") === "2");
        const selIcon = Boolean(
          tr.querySelector('input[type="radio"]:checked, [role="radio"][aria-checked="true"], .urSTRowSelIcon, .urSTRowSelSecIcon, .urST4LbSelIcon, .lsTblRowSel, .urSTSel')
        );
        const selected = Boolean(ariaSel || sstSel || selIcon || /\burSTRowSelIcon\b|\burST4LbSelIcon\b/i.test(rowCls));

        const meta = { triggerCellId, selected, tableId: tblId };
        if (ownsId) leftMetaByKey[ownsId] = meta;
        if (tblId && rr > 0) leftMetaByKey[`${tblId}|${rr}`] = meta;
      });
    };
    regTables.forEach(collectLeftMeta);

    // 4. Parse data rows (<tbody hpm="none"> / -mrss-cont-none-Row-k / normal LIST_VIEW rows)
    const rowsByKey = new Map();
    const seenTr = new Set();

    regTables.forEach((tbl) => {
      const tidMatch = (tbl.getAttribute("id") || "").match(/^(WD[0-9A-F]+)/i);
      const tblHintMatch = tidMatch ? tidMatch[1] : null;
      const inlineHeaders = Array.from(tbl.querySelectorAll('th, [role="columnheader"]')).map((th) =>
        cleanSapCellText(th.textContent || "").toLowerCase()
      );
      const colHeaders = (tblHintMatch && headersByBaseId[tblHintMatch]) || (inlineHeaders.length ? inlineHeaders : []);

      Array.from(tbl.querySelectorAll('tr[rr], tr[id*="-mrss-cont-none-Row-"]')).forEach((tr) => {
        if (seenTr.has(tr)) return;
        seenTr.add(tr);
        const trId = tr.getAttribute("id") || "";
        const outerHtml = tr.outerHTML || "";
        if (/V_LIST|SERVICE_FPM_CE|ID_00010020/i.test(outerHtml)) return;
        if (/-mrss-cont-left-Row-/i.test(trId)) return;
        const parentTbody = tr.parentElement;
        if (parentTbody && parentTbody.getAttribute("hpm") === "left") return;

        const rrAttr = tr.getAttribute("rr");
        const idRowM = trId.match(/-mrss-cont-none-Row-(\d+)$/i);
        const rr = rrAttr !== null ? parseInt(rrAttr, 10) : (idRowM ? parseInt(idRowM[1], 10) + 1 : 0);
        if (isNaN(rr) || rr < 1) return;

        const rowTblMatch = trId.match(/^(WD[0-9A-F]+)/i);
        const rowTableId = (rowTblMatch && rowTblMatch[1]) || tblHintMatch || "WD5A";
        if (!tableId && rowTableId) tableId = rowTableId;

        const tdEls = Array.from(tr.children).filter((el) => el.tagName === "TD");
        if (tdEls.length < 4) return;

        const hintVal = (pattern) => {
          const matchEl = tr.querySelector(`[data-hint*="${pattern}"]`);
          return matchEl ? extractSapNodeValue(matchEl) : "";
        };

        const cellTexts = tdEls.map((td) => extractSapNodeValue(td));
        const colByHeader = (rx) => {
          if (!colHeaders || colHeaders.length === 0) return "";
          const offset = colHeaders.length > cellTexts.length && tdEls[0] && tdEls[0].getAttribute("subct") !== "SC" ? 1 : 0;
          const idx = colHeaders.findIndex((h) => rx.test(h));
          const dataIdx = idx - offset;
          return dataIdx >= 0 && dataIdx < cellTexts.length ? cellTexts[dataIdx] : "";
        };
        const nonSelector = cellTexts.filter((t, i) => {
          const subct = tdEls[i].getAttribute("subct") || "";
          return subct !== "SC" && !/^yes$|^no$/i.test(t) && t !== "";
        });

        const dateCells = cellTexts.filter((t) => /^\d{2}\.\d{2}\.\d{4}$/.test(t));
        const course = hintVal("SM_SHORT_FPM_CE");
        const year = hintVal("YEAR_FPM_CE");
        const period = hintVal("PERIT_FPM_CE");
        const courseAndSession =
          [course, year, period].filter(Boolean).join(" ") ||
          hintVal("SM_") ||
          colByHeader(/course\/consultation|session/i) ||
          nonSelector[0] ||
          "";

        const className = hintVal("EVENT_FPM_CE") || hintVal("E_STEXT") || colByHeader(/^class$/i) || nonSelector[1] || "";
        const bookingSource = hintVal("ORIGIN_FPM_CE") || hintVal("ORIGIN") || colByHeader(/booking\s*source/i) || nonSelector[2] || "";
        const status =
          hintVal("SMSTATUS_FPM_CE") ||
          hintVal("STATUS") ||
          colByHeader(/booking\s*status/i) ||
          nonSelector.find((t) => /book|reserv|cancel|wait|complet/i.test(t)) ||
          nonSelector[3] ||
          "";
        const bookingType =
          hintVal("BOOKING_TYPE_FPM_CE") ||
          hintVal("BOOKING_TYPE") ||
          colByHeader(/booking\s*type/i) ||
          nonSelector.find((t) => /regular|reserv|wait|definit/i.test(t) && t !== status) ||
          nonSelector[4] ||
          "";
        const startDate = hintVal("BEGDA_FPM_CE") || hintVal("BEGDA") || colByHeader(/start\s*date/i) || dateCells[0] || "";
        const endDate =
          hintVal("ENDDA_FPM_CE") || hintVal("ENDDA") || colByHeader(/end\s*date/i) || dateCells[1] || dateCells[dateCells.length - 1] || "";

        const leftMeta = leftMetaByKey[trId] || leftMetaByKey[`${rowTableId}|${rr}`] || null;
        const scCell = tr.querySelector('td[subct="SC"], td[subct="STC"], td[id^="WD"]');
        const triggerCellId = (leftMeta && leftMeta.triggerCellId) || (scCell ? scCell.getAttribute("id") || "" : "");
        const rowCls = (tr.getAttribute("class") || "") + " " + (scCell ? scCell.getAttribute("class") || "" : "");
        const ariaSel = tr.getAttribute("aria-selected") === "true" || (scCell && scCell.getAttribute("aria-selected") === "true");
        const radioChecked = Boolean(tr.querySelector('input[type="radio"]:checked, [role="radio"][aria-checked="true"], .lsTblRowSel, .urSTSel'));
        const selected = Boolean((leftMeta && leftMeta.selected) || ariaSel || radioChecked || /Sel/i.test(rowCls));

        if (courseAndSession || className || status) {
          const rowObj = {
            rowIndex: rr,
            tableId: rowTableId,
            triggerCellId,
            selected,
            course,
            year,
            period,
            courseAndSession,
            className,
            bookingSource,
            status,
            bookingType,
            startDate,
            endDate,
          };
          const dedupKey = `${rowTableId}|${rr}`;
          const prev = rowsByKey.get(dedupKey);
          const scoreRow = (r) =>
            (r.courseAndSession ? 1 : 0) +
            (r.className ? 1 : 0) +
            (r.status ? 1 : 0) +
            (r.startDate ? 1 : 0) +
            (r.triggerCellId ? 1 : 0);
          if (!prev || scoreRow(rowObj) >= scoreRow(prev)) {
            rowsByKey.set(dedupKey, rowObj);
          }
        }
      });
    });

    const rows = Array.from(rowsByKey.values()).sort((a, b) => a.rowIndex - b.rowIndex);
    return { tableId, rows };
  }

  function parseRegistrationDetailsPanel(vdomOrHtml) {
    const root = ensureDomRoot(vdomOrHtml);
    const labelMap = {};
    const changeSequences = { Changed: [], Created: [] };
    let itemTotalCurrency = "";

    const labels = Array.from(root.querySelectorAll('label, [ct="L"]'));
    labels.forEach((lbl) => {
      const rawText = cleanSapCellText(lbl.textContent || "")
        .replace(/:\s*$/, "")
        .replace(/^([A-Za-z])\s+(ate|ime\s*slot|ttendance\s*status|nstalment\s*type|ank\s*instalment)$/i, "$1$2")
        .trim();
      if (!rawText) return;
      const keyLower = rawText.toLowerCase();

      // 1. Resolve primary value via `for` attribute
      let val = "";
      const forId = lbl.getAttribute("for");
      if (forId) {
        const target = root.querySelector(`[id="${CSS.escape(forId)}"]`);
        if (target) val = extractSapNodeValue(target);
      }

      // 2. Fallback or multi-column extraction in same row (e.g. Changed: MABDELMALAK 02.12.2026 12:38:12, or Amount + Currency EGP)
      const parentTd = lbl.closest("td");
      const parentTr = lbl.closest("tr");
      if (parentTd && parentTr) {
        const trTds = Array.from(parentTr.children).filter((el) => el.tagName === "TD");
        const myIdx = trTds.indexOf(parentTd);
        if (myIdx >= 0) {
          const collected = [];
          for (let j = myIdx + 1; j < trTds.length; j++) {
            const sib = trTds[j];
            if (sib.querySelector('label, [ct="L"]')) break;
            const txt = extractSapNodeValue(sib);
            if (txt) collected.push(txt);
          }
          if (!val && collected.length > 0) val = collected[0];
          if (keyLower === "payable amount" || keyLower === "discount amount" || keyLower === "total amount") {
            const curItem = collected.find((c) => /^[A-Z]{3}(?:\s|$)/.test(c));
            const curM = curItem ? curItem.match(/^([A-Z]{3})\b/) : null;
            if (curM && !itemTotalCurrency) itemTotalCurrency = curM[1];
          }
          if (keyLower === "changed" || keyLower === "created") {
            const combined = [];
            if (val) combined.push(val);
            collected.forEach((c) => {
              if (!combined.includes(c)) combined.push(c);
            });
            if (keyLower === "changed" && combined.length > changeSequences.Changed.length) {
              changeSequences.Changed = combined;
            }
            if (keyLower === "created" && combined.length > changeSequences.Created.length) {
              changeSequences.Created = combined;
            }
          }
        }
      }

      if (val && (labelMap[keyLower] === undefined || labelMap[keyLower] === "")) {
        labelMap[keyLower] = val;
      }
    });

    // Extract Course fee and Services table rows (ID_00010020:LIST_VIEW; supports nested & sibling -mrss-hdr/-mrss-cont tables)
    const services = [];
    const seenServices = new Set();
    const serviceTables = [];
    const seenSvcTbl = new Set();
    const addSvcTbl = (t) => {
      if (t && !seenSvcTbl.has(t)) {
        seenSvcTbl.add(t);
        serviceTables.push(t);
      }
    };
    Array.from(root.querySelectorAll("table")).forEach((tbl) => {
      const txt = tbl.textContent || "";
      const htmlStr = tbl.innerHTML || "";
      const hint = tbl.getAttribute("data-hint") || "";
      if (
        !/Service\s+description/i.test(txt) &&
        !/Discounted\s+fee/i.test(txt) &&
        !/DISCOUNT_FEE|PAYABLE_AMT|SERVICE_FPM_CE|ID_00010020/i.test(`${hint} ${htmlStr}`)
      ) {
        return;
      }
      addSvcTbl(tbl);
      const id = tbl.getAttribute("id") || "";
      const baseM = id.match(/^(WD[0-9A-F]+)/i);
      if (baseM) {
        addSvcTbl(root.querySelector(`[id="${CSS.escape(`${baseM[1]}-mrss-cont-none-content`)}"]`));
      }
    });
    serviceTables.forEach((tbl) => {
      Array.from(tbl.querySelectorAll('tr[rr], tr[id*="-mrss-cont-none-Row-"]')).forEach((tr) => {
        const trId = tr.getAttribute("id") || "";
        if (/-mrss-cont-left-Row-/i.test(trId)) return;
        const parentTbody = tr.parentElement;
        if (parentTbody && parentTbody.getAttribute("hpm") === "left") return;

        const tdEls = Array.from(tr.children).filter((el) => el.tagName === "TD");
        const cells = tdEls.map((td) => extractSapNodeValue(td));
        // Expected columns: [selector], Service description, Fee, Discount, Discounted fee, Payable amount, Currency, Sponsored (%), Cancelled
        const feeIdx = cells.findIndex((c) => /^-?\d[\d.,]*-?$/.test(c));
        if (feeIdx < 0) return;
        const svcHintEl = tr.querySelector('[data-hint*="SERVICE_FPM_CE"]');
        const svcFromHint = svcHintEl ? extractSapNodeValue(svcHintEl) : "";
        const serviceDescription =
          svcFromHint || (feeIdx > 0 ? (cells[feeIdx - 1] && !/^(Yes|No)$/i.test(cells[feeIdx - 1]) ? cells[feeIdx - 1] : "") : "");
        const fee = cells[feeIdx] || "";
        const discount = cells[feeIdx + 1] || "";
        const discountedFee = cells[feeIdx + 2] || "";
        const payableAmount = cells[feeIdx + 3] || "";
        const currency = cells[feeIdx + 4] || "";
        const sponsoredPct = cells[feeIdx + 5] || "";
        const cancelled = cells[feeIdx + 6] || "";
        if (currency && !itemTotalCurrency) itemTotalCurrency = currency;
        const k = `${serviceDescription}|${fee}|${discount}|${payableAmount}|${currency}|${cancelled}`;
        if (!seenServices.has(k)) {
          seenServices.add(k);
          services.push({
            serviceDescription,
            fee,
            discount,
            discountedFee,
            payableAmount,
            currency,
            sponsoredPct,
            cancelled,
          });
        }
      });
    });

    const pick = (...keys) => {
      for (const k of keys) {
        if (labelMap[k] !== undefined && labelMap[k] !== "") return labelMap[k];
      }
      return "";
    };

    const parseChangeSeq = (arr, fallbackUser) => {
      const joined = arr.length ? arr : fallbackUser ? [fallbackUser] : [];
      let user = "";
      let date = "";
      let time = "";
      joined.forEach((rawItem) => {
        const item = stripSapPlaceholderText(rawItem);
        if (!item) return;
        const dM = item.match(/\b(\d{2}\.\d{2}\.\d{4})\b/);
        const tM = item.match(/\b(\d{2}:\d{2}(?::\d{2})?)\b/);
        if (dM && !date) {
          date = dM[1];
          const rem = stripSapPlaceholderText(item.replace(dM[0], "").trim());
          if (rem && !user) user = rem;
          return;
        }
        if (tM && !time) {
          time = tM[1];
          return;
        }
        if (!user && !/^(?:user\s*name|date\s+in\s+format)/i.test(item)) {
          user = item;
        }
      });
      return { user, date, time, raw: [user, date, time].filter(Boolean).join(" ") || joined.join(" ") };
    };

    const fullText = cleanSapCellText(root.textContent || "");
    const regHdrM = fullText.match(/Registration:\s*(\d{7,12})\s*,[^,]*,[^,]*,\s*([A-Za-z0-9.+ -]{1,20})/i);
    const headerLevel = regHdrM ? regHdrM[2].trim() : "";

    let ptDate = pick("date", "test date", "appointment date", "consultation date");
    let ptTimeSlot = pick("time slot", "timeslot", "time").replace(/\s+/g, " ").trim();
    let ptAttendanceStatus = pick("attendance status", "attended status", "attendance");

    // Fallback scan of ComboBox / Input values inside Placement test section if label `for` was indirect
    if (!ptTimeSlot || !ptDate) {
      const allInputs = Array.from(root.querySelectorAll("input"));
      for (const inp of allInputs) {
        const v = readInputOrLsdataValue(inp);
        if (!v) continue;
        if (!ptTimeSlot && /^\d{1,2}:\d{2}(?::\d{2})?\s*[-–]\s*\d{1,2}:\d{2}(?::\d{2})?/.test(v)) {
          ptTimeSlot = v.replace(/\s+/g, " ").trim();
        }
      }
    }

    const catalogBegin = pick("begin", "start date");
    const catalogEnd = pick("end", "end date");

    return {
      headerLevel,
      itemTotal: {
        payableAmount: pick("payable amount"),
        discountAmount: pick("discount amount"),
        totalAmount: pick("total amount"),
        currency: itemTotalCurrency || (services[0] && services[0].currency) || "EGP",
      },
      paymentOptions: {
        instalmentType: pick("instalment type", "installment type"),
        bankInstalment: pick("bank instalment", "bank installment"),
      },
      placementTest: {
        date: ptDate,
        timeSlot: ptTimeSlot,
        attendanceStatus: ptAttendanceStatus,
      },
      courseDetails: {
        course: pick("course"),
        year: pick("year"),
        period: pick("period"),
        origin: pick("origin"),
        status: pick("status"),
        className: pick("class"),
        begin: ptDate || catalogBegin,
        end: ptDate || catalogEnd,
        catalogBegin,
        catalogEnd,
        cancDate: pick("canc.date", "canc. date", "cancellation date"),
        reason: pick("reason"),
      },
      changeData: {
        changed: parseChangeSeq(changeSequences.Changed, pick("changed")),
        created: parseChangeSeq(changeSequences.Created, pick("created")),
      },
      services,
      rawLabels: labelMap,
    };
  }

  function extractListViewClassIds(rawXml) {
    const map = {};
    if (!rawXml) return map;
    const unescaped = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const dec = decodeHtmlEntities(unescaped);

    // SAP LIST_VIEW.EVENT_FPM_CE stores key ("4":"0011xxxx") and display text ("5":"<className>") inside lsdata
    const tagRe = /<[^>]*\blsdata='(\{[^']*\})'[^>]*>/gi;
    let m;
    while ((m = tagRe.exec(dec)) !== null) {
      const fullTag = m[0];
      const ls = m[1];
      if (!/"4"\s*:\s*"00\d{6}"/i.test(ls) && !/LIST_VIEW\.EVENT_FPM_CE|ZHER_DE_EV_UNIQUE_ID/i.test(fullTag)) {
        continue;
      }
      const keyM = ls.match(/"4"\s*:\s*"(\d{8})"/);
      const valM = ls.match(/"5"\s*:\s*"([^"]+)"/);
      if (keyM && valM) {
        const clsText = cleanSapCellText(valM[1]);
        if (clsText && !/Teaching\s+Centre/i.test(clsText)) {
          map[keyM[1]] = clsText;
        }
      }
    }
    return map;
  }

  function buildClassSlotKeys(cls) {
    if (!cls) return { branchCode: "", termKey: "", daysKey: "", timeKey: "", exactKey: "", dayKey: "" };
    const classStr = String(cls.className || "");
    const sessionStr = String(cls.session || "");
    const courseStr = String(cls._courseCode || cls.courseCode || "");
    const locStr = String(cls.location || cls._centreName || "");

    // 1. Canonical Branch Code (AGU, CTS, OCT, HEL, AIS, ALX, KLS)
    let branchCode = "";
    const prefM = `${courseStr} ${classStr} ${locStr}`.toUpperCase().match(/\b(AGU|CTS|OCT|HEL|AIS|NCA|ALX|BSA|KLS)\b/);
    if (prefM) {
      branchCode = prefM[1] === "NCA" ? "AIS" : prefM[1] === "BSA" ? "ALX" : prefM[1];
    } else if (cls._centreKey) {
      const cObj = TEACHING_CENTRES.find((c) => c.key === cls._centreKey);
      if (cObj) branchCode = cObj.code === "NCA" ? "AIS" : cObj.code === "BSA" ? "ALX" : cObj.code;
    }

    // 2. Canonical Term Key (T1..T11 or S1..S3)
    let termKey = "";
    if (cls.termText) {
      termKey = String(cls.termText).trim().toUpperCase();
    } else if (cls.termNum !== undefined && cls.termNum !== null && cls.termNum < 900) {
      termKey = `T${cls.termNum}`;
    } else {
      const tm = `${classStr} ${sessionStr}`.match(/\b(?:Term\s*|T)(\d{1,2})\b/i);
      const sm = `${classStr} ${sessionStr}`.match(/\b(?:SC|S|Summer\s*(?:Camp\s*)?)(\d{1,2})\b/i);
      if (tm) termKey = `T${parseInt(tm[1], 10)}`;
      else if (sm) termKey = `S${parseInt(sm[1], 10)}`;
    }

    // 3. Canonical Days & Time (24h compact "HH:MM-HH:MM")
    const sched = (cls.daysText && cls.timeRange24h) ? cls : parseClassScheduleInfo(classStr, sessionStr);
    const daysArr = String(sched.daysText || "")
      .split(/[\/\s,]+/)
      .map((d) => d.trim().slice(0, 3).toLowerCase())
      .filter(Boolean);
    const daysKey = Array.from(new Set(daysArr)).sort().join("/");
    const timeKey = String(sched.timeRange24h || "").replace(/\s+/g, "");

    const exactKey = (branchCode && termKey && daysKey && timeKey)
      ? `${branchCode}|${termKey}|${daysKey}|${timeKey}`
      : "";
    const dayKey = (branchCode && termKey && daysKey)
      ? `${branchCode}|${termKey}|${daysKey}`
      : "";

    return { branchCode, termKey, daysKey, timeKey, exactKey, dayKey };
  }

  function computeSiblingScheduleMatches(currentClasses, otherChildrenWorkspaces) {
    const exactMap = new Map();
    const dayMap = new Map();
    const others = Array.isArray(otherChildrenWorkspaces)
      ? otherChildrenWorkspaces.filter((w) => w && Array.isArray(w.classesList) && w.classesList.length > 0)
      : [];
    if (!Array.isArray(currentClasses) || currentClasses.length === 0 || others.length === 0) {
      return { exactMap, dayMap, matchedExactRowCount: 0, totalOtherKidsWithSchedules: others.length };
    }

    const exactIndex = new Map();
    const dayIndex = new Map();
    others.forEach((sib, sibIdx) => {
      const sid = String(sib.studentId || "");
      const fullName = String(sib.fullName || sid || "Sibling").trim();
      const firstName = String(sib.firstName || fullName.split(/\s+/)[0] || "Sibling").trim();
      const sibLevel = String(sib.level || "").trim();
      const seenExactForSib = new Set();
      const seenDayForSib = new Set();

      sib.classesList.forEach((sc) => {
        const keys = buildClassSlotKeys(sc);
        const matchObj = {
          studentId: sid,
          firstName,
          fullName,
          level: sibLevel || sc.academicLevel || "",
          className: sc.displayClassName || sc.className || "",
          rawClassName: sc.className || "",
          timeRange12h: sc.timeRange12h || "",
          remainingCapacityNum: sc.remainingCapacityNum,
          maxCapacity: sc.maxCapacity || 0,
          termKey: keys.termKey,
          branchCode: keys.branchCode,
          colorIdx: sibIdx,
        };
        if (keys.exactKey && !seenExactForSib.has(keys.exactKey)) {
          seenExactForSib.add(keys.exactKey);
          if (!exactIndex.has(keys.exactKey)) exactIndex.set(keys.exactKey, []);
          exactIndex.get(keys.exactKey).push(matchObj);
        }
        if (keys.dayKey && !seenDayForSib.has(keys.dayKey)) {
          seenDayForSib.add(keys.dayKey);
          if (!dayIndex.has(keys.dayKey)) dayIndex.set(keys.dayKey, []);
          dayIndex.get(keys.dayKey).push(matchObj);
        }
      });
    });

    let matchedExactRowCount = 0;
    currentClasses.forEach((cls) => {
      const keys = buildClassSlotKeys(cls);
      const exactHits = keys.exactKey ? (exactIndex.get(keys.exactKey) || []) : [];
      if (exactHits.length > 0) {
        exactMap.set(cls, exactHits);
        matchedExactRowCount++;
      }
      if (keys.dayKey && dayIndex.has(keys.dayKey)) {
        const exactIds = new Set(exactHits.map((m) => m.studentId));
        const dayOnlyHits = dayIndex.get(keys.dayKey).filter((m) => !exactIds.has(m.studentId));
        if (dayOnlyHits.length > 0) {
          dayMap.set(cls, dayOnlyHits);
        }
      }
    });

    return {
      exactMap,
      dayMap,
      matchedExactRowCount,
      totalOtherKidsWithSchedules: others.length,
    };
  }

  function padStudentId10(rawId) {
    const clean = String(rawId || "").trim();
    if (!clean) return "";
    const padded = clean.padStart(10, "0");
    return /^0+$/.test(padded) ? "" : padded;
  }

  function normalizeContactPhone(raw) {
    let digits = String(raw || "").replace(/\D+/g, "");
    if (!digits) return "";
    if (digits.startsWith("0020") && digits.length >= 12) digits = digits.slice(4);
    else if (digits.startsWith("20") && digits.length >= 11) digits = digits.slice(2);
    if (digits.startsWith("0") && digits.length >= 10) digits = digits.slice(1);
    if (digits.length < 9 || /^(\d)\1+$/.test(digits)) return "";
    return digits;
  }

  function normalizeContactEmail(raw) {
    const email = String(raw || "").trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return "";
    if (/britishcouncil\.|noemail|no-email|none@|na@|test@|example\.|unknown@/i.test(email)) return "";
    return email;
  }

  function updateRecentStudentsList(prevList, entry, opts = {}) {
    const maxCount = Number.isFinite(opts.maxCount) && opts.maxCount > 0 ? Math.floor(opts.maxCount) : 5;
    const prev = Array.isArray(prevList) ? prevList : [];
    const sId = padStudentId10(entry && (entry.studentNumber || entry.studentId));
    if (!sId) return prev.slice(0, maxCount);

    const normalizedEntry = {
      ...entry,
      studentNumber: sId,
      studentId: sId,
    };

    const deduped = prev.filter((x) => padStudentId10(x && (x.studentNumber || x.studentId)) !== sId);
    const result = [normalizedEntry, ...deduped];

    const activeSet = new Set();
    const rawGroup = opts.activeGroupIds;
    if (rawGroup) {
      rawGroup.forEach((id) => {
        const pid = padStudentId10(id);
        if (pid) activeSet.add(pid);
      });
    }

    const activeCount = result.filter((x) => activeSet.has(padStudentId10(x.studentNumber || x.studentId))).length;
    const targetLen = Math.max(maxCount, activeCount);

    while (result.length > targetLen) {
      let dropIdx = -1;
      for (let i = result.length - 1; i >= 0; i--) {
        const xId = padStudentId10(result[i].studentNumber || result[i].studentId);
        if (!activeSet.has(xId)) {
          dropIdx = i;
          break;
        }
      }
      if (dropIdx === -1) break;
      result.splice(dropIdx, 1);
    }

    return result;
  }

  function resolveSiblingGroupMembers({ activeStudentId, currentResults, familyGroups, studentFamilyMap, cache, recentStudents }) {
    const activeId = padStudentId10(activeStudentId);
    if (!activeId) return { members: [], siblingIds: new Set(), isDuplicateSameStudent: false };

    const normName = (s) => {
      if (global.SAPClient && typeof global.SAPClient.normalizeStudentName === "function") {
        return global.SAPClient.normalizeStudentName(s || "");
      }
      return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
    };
    const fmtName = (s) => {
      if (global.SAPClient && typeof global.SAPClient.formatStudentName === "function") {
        return global.SAPClient.formatStudentName(s || "");
      }
      return String(s || "").trim();
    };

    const mappedGroupId = studentFamilyMap && studentFamilyMap[activeId];
    const mappedGroup = mappedGroupId && familyGroups && Array.isArray(familyGroups[mappedGroupId])
      ? familyGroups[mappedGroupId]
      : null;

    let baseGroup = null;
    if (mappedGroup && mappedGroup.some((r) => padStudentId10(r.studentNumber || r.studentId) === activeId)) {
      baseGroup = mappedGroup;
    } else if (Array.isArray(currentResults) && currentResults.some((r) => padStudentId10(r.studentNumber || r.studentId) === activeId)) {
      baseGroup = currentResults;
    }

    const memberMap = new Map();
    const upsertMember = (raw) => {
      if (!raw) return;
      const sid = padStudentId10(raw.studentNumber || raw.studentId);
      if (!sid) return;
      const cRec = cache && cache[sid];
      const prof = cRec && cRec.profile;
      const fullName = fmtName((prof && prof.fullName) || raw.fullName || `${raw.firstName || ""} ${raw.lastName || ""}` || sid);
      const firstName = fmtName((prof && prof.firstName) || raw.firstName || fullName.split(/\s+/)[0] || sid);
      memberMap.set(sid, {
        ...raw,
        studentNumber: sid,
        studentId: sid,
        fullName,
        firstName,
        dob: (prof && prof.dob) || raw.dob || "",
        teachingCentre: (prof && prof.teachingCentre) || raw.teachingCentre || "",
        familyGroupId: raw.familyGroupId || mappedGroupId || "",
      });
    };

    if (Array.isArray(baseGroup)) {
      baseGroup.forEach(upsertMember);
    }

    const activeRec = cache && cache[activeId];
    const activeProf = activeRec && activeRec.profile;
    const activePhone = activeProf ? normalizeContactPhone(activeProf.phone) : "";
    const activeEmail = activeProf ? normalizeContactEmail(activeProf.email) : "";

    if (!memberMap.has(activeId) && (activeProf || (Array.isArray(recentStudents) && recentStudents.some((x) => padStudentId10(x.studentNumber) === activeId)))) {
      const rsSelf = (recentStudents || []).find((x) => padStudentId10(x.studentNumber) === activeId);
      upsertMember(rsSelf || { studentNumber: activeId, studentId: activeId });
    }

    if ((activePhone || activeEmail) && Array.isArray(recentStudents)) {
      recentStudents.forEach((rs) => {
        const rSid = padStudentId10(rs && (rs.studentNumber || rs.studentId));
        if (!rSid || rSid === activeId || memberMap.has(rSid)) return;
        const rProf = cache && cache[rSid] && cache[rSid].profile;
        if (!rProf) return;
        const rPhone = normalizeContactPhone(rProf.phone);
        const rEmail = normalizeContactEmail(rProf.email);
        if ((activePhone && rPhone && rPhone === activePhone) || (activeEmail && rEmail && rEmail === activeEmail)) {
          upsertMember(rs);
        }
      });
    }

    const members = Array.from(memberMap.values());
    if (members.length <= 1) {
      return { members: [], siblingIds: new Set(), isDuplicateSameStudent: false };
    }

    const distinctNames = new Set(members.map((m) => normName(m.fullName)).filter(Boolean));
    if (distinctNames.size <= 1) {
      return { members: [], siblingIds: new Set(), isDuplicateSameStudent: true };
    }

    const activeEntry = memberMap.get(activeId);
    const activeNorm = normName(activeEntry ? activeEntry.fullName : (activeProf && activeProf.fullName) || "");
    const siblingIds = new Set();
    members.forEach((m) => {
      if (m.studentId !== activeId && (!activeNorm || normName(m.fullName) !== activeNorm)) {
        siblingIds.add(m.studentId);
      }
    });

    if (siblingIds.size === 0) {
      return { members: [], siblingIds, isDuplicateSameStudent: true };
    }

    return { members, siblingIds, isDuplicateSameStudent: false };
  }

  Object.assign(global.SAPClient, {
    TEACHING_CENTRES,
    ACADEMIC_LEVEL_KEYS,
    DEFAULT_REG_CONTROLS,
    stepHexId,
    addOneYearToSapDate,
    formatSapAmount,
    formatClassTime12h,
    formatClassTime24h,
    parseClassScheduleInfo,
    resolveSapCourseForLevel,
    parseRegistrationControls,
    parseVListHeaders,
    parseRegistrationClasses,
    parseSapMessages,
    parseExistingRegistrationsList,
    parseRegistrationDetailsPanel,
    extractListViewClassIds,
    buildClassSlotKeys,
    computeSiblingScheduleMatches,
    normalizeContactPhone,
    normalizeContactEmail,
    updateRecentStudentsList,
    resolveSiblingGroupMembers,
    findRecentCancelledBookings,
    cancelledBookingToClassItem,
    getBookingRebookKey,
    recordAgentReservationBatch,
    getAgentReservationBatch,
    isPrebookedBooking,
    isBookedBooking,
    isWaitlistBooking,
    isActiveBooking,
    extractBookingTermKey,
    isSameTermBooking,
    isTermAlreadyBooked,
  });
})(window);
