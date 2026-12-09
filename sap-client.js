// ============================================================================
// SAP Web Dynpro Connector, Delta DOM Engine & Screen Parsers
// Exact battle-tested SAPEVENTQUEUE protocol for Z_HER_WA_STUDENT
// ============================================================================
(function (global) {
  const SAP_ORIGIN = "https://prd-sap.sms.britishcouncil.org";
  const BASE_SAP_URL = `${SAP_ORIGIN}/sap/bc/webdynpro/sap/z_her_wa_student?WDCONFIGURATIONID=Z_HER_AC_STUDENT`;

  const DEFAULT_CONTROLS = {
    studentId: "WD80",
    studentIdList: "WD81",
    firstName: "WDA8",
    lastName: "WDD2",
    anyName: "WDFC",
    email: "WD02A0",
    telephone: "WD02C9",
    searchBtn: "WD03C4",
    clearBtn: "WD03C6",
    resetBtn: "WD03C8",
    resultsTable: "WD03F1",
    historyMenuBtn: "WD0A49",
    historyPopupId: "WD0A4E",
    bookingHistoryItemId: "WD0A4A",
    backFromHistoryBtn: "WD0A5F",
  };

  function decodeHtmlEntities(str) {
    if (!str) return "";
    return String(str)
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'");
  }

  function cleanSapCellText(raw) {
    const s = decodeHtmlEntities(raw || "")
      .replace(/[\u00a0\ufffd]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return s === "Empty" ? "" : s;
  }

  function formatStudentName(rawName) {
    if (!rawName) return "";
    return String(rawName)
      .trim()
      .split(/\s+/)
      .map((word) => {
        if (!word) return "";
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      })
      .join(" ");
  }

  function normalizeStudentName(name) {
    return String(name || "")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, "")
      .replace(/\s+/g, " ");
  }

  function getLevelRank(profile) {
    if (!profile) return 0;
    if (profile.isNoLevel) return 0;
    const lvl = String(profile.level || profile.outsideLevel || "").trim();
    if (!lvl || /no level|unassigned|not assigned|راسب|ساقط/i.test(lvl)) return 0;
    if (/^a0$|^beginner\s*\(a0\)$/i.test(lvl) && !profile.detectedLevelFromNotes) return 1;
    return 2; // Specific level (e.g. Beginner B, Primary Plus 1, A1, B2, Starter B)
  }

  function sapEscape(str) {
    if (str === null || str === undefined) return "";
    const s = String(str);
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (/^[a-zA-Z0-9_.\-]$/.test(ch)) {
        out += ch;
      } else {
        const hex = ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
        out += `~${hex}`;
      }
    }
    return out;
  }

  function parsePastedAuth(input) {
    const text = String(input || "").trim();
    if (!text) return { cookie: "", contextUrl: "", secureId: "" };

    let cookie = text;
    let contextUrl = "";
    let secureId = "";

    if (text.includes("fetch(") || text.includes('"cookie"') || text.includes("'cookie'")) {
      const cookieMatch = text.match(/["']cookie["']\s*:\s*["']([^"']+)["']/i);
      if (cookieMatch) cookie = cookieMatch[1];

      const urlMatch = text.match(/fetch\(\s*["']([^"']+)["']/i);
      if (urlMatch && urlMatch[1].includes("sap-contextid=")) {
        contextUrl = urlMatch[1];
      }

      const secMatch = text.match(/sap-wd-secure-id=([A-Za-z0-9_%]+)/i);
      if (secMatch) secureId = decodeURIComponent(secMatch[1]);
    } else if (text.includes("curl ")) {
      const cookieMatch = text.match(/(?:-H|--header|-b|--cookie)\s+["'](?:cookie:\s*)?([^"']+)["']/i);
      if (cookieMatch) cookie = cookieMatch[1];
    } else if (text.toLowerCase().startsWith("cookie:")) {
      cookie = text.slice(7).trim();
    }

    return { cookie: cookie.trim(), contextUrl, secureId };
  }

  function mergeCookies(existingCookieStr, setCookieHeader) {
    if (!setCookieHeader) return existingCookieStr;
    const map = new Map();
    String(existingCookieStr || "")
      .split(";")
      .map((p) => p.trim())
      .filter(Boolean)
      .forEach((pair) => {
        const idx = pair.indexOf("=");
        if (idx > 0) {
          map.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
        }
      });

    const reserved = new Set(["path", "domain", "expires", "max-age", "secure", "httponly", "samesite"]);
    const parts = String(setCookieHeader).split(/,(?=\s*[A-Za-z0-9_\-]+=)/);
    for (const part of parts) {
      const firstSeg = part.split(";")[0].trim();
      const eq = firstSeg.indexOf("=");
      if (eq > 0) {
        const k = firstSeg.slice(0, eq).trim();
        const v = firstSeg.slice(eq + 1).trim();
        if (!reserved.has(k.toLowerCase())) {
          map.set(k, v);
        }
      }
    }

    return Array.from(map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  /**
   * Builds the mandatory LoadingPlaceHolder_Load POST body required by SAP Web Dynpro
   * right after GET /z_her_wa_student before any Search/ComboBox events can be sent.
   */
  function buildLoadingPlaceholderBody(secureId) {
    const queue = "ClientInspector_Notify~E002Id~E004WD01~E005Data~E004ClientWidth~003A1920px~003BClientHeight~003A960px~003BScreenWidth~003A1920px~003BScreenHeight~003A1080px~003BScreenOrientation~003Alandscape~003BThemedValueHelpHeight~003A700px~003BThemedValueHelpWidth~003A1080px~003BThemedTableRowHeight~003A33px~003BThemedFormLayoutRowHeight~003A32px~003BThemedSvgLibUrls~003A~007B~0022SAPGUI-icons~0022~003A~0022https~003A~002F~002Fprd-sap.sms.britishcouncil.org~002Fsap~002Fpublic~002Fbc~002Fur~002Fnw5~002Fthemes~002F~00257ecache-20260505114737~002FUR~002Fls~002Fsap_fiori_3~002Fsvg~002Flibs~002FSAPGUI-icons.svg~0022~002C~0022SAPWeb-icons~0022~003A~0022https~003A~002F~002Fprd-sap.sms.britishcouncil.org~002Fsap~002Fpublic~002Fbc~002Fur~002Fnw5~002Fthemes~002F~00257ecache-20260505114737~002FUR~002Fls~002Fsap_fiori_3~002Fsvg~002Flibs~002FSAPWeb-icons.svg~0022~007D~003BThemeTags~003AFiori_3~002CTouch~003BDeviceType~003ADESKTOP~003BDocumentDomain~003Asms.britishcouncil.org~003BClientURL~003Ahttps~003A~002F~002Fprd-sap.sms.britishcouncil.org~002Fsap~002Fbc~002Fwebdynpro~002Fsap~002Fz_her_wa_student~003FWDCONFIGURATIONID~003DZ_HER_AC_STUDENT~0023~003BIsTopWindow~003ATRUE~003BParentAccessible~003ATRUE~E003~E002ResponseData~E004delta~E005EnqueueCardinality~E004single~E003~E002~E003~E001ClientInspector_Notify~E002Id~E004WD02~E005Data~E004ThemedTableRowHeight~003A25px~E003~E002ResponseData~E004delta~E005EnqueueCardinality~E004single~E003~E002~E003~E001LoadingPlaceHolder_Load~E002Id~E004_loadingPlaceholder_~E003~E002ResponseData~E004delta~E005ClientAction~E004submit~E003~E002~E003~E001Form_Request~E002Id~E004sap.client.SsrClient.form~E005Async~E004false~E005FocusInfo~E004~E005Hash~E004~E005DomChanged~E004false~E005IsDirty~E004false~E003~E002ResponseData~E004delta~E003~E002~E003";
    return `sap-charset=utf-8&sap-wd-secure-id=${encodeURIComponent(secureId)}&fesrAppName=Z_HER_WA_STUDENT~Z_HER_AC_STUDENT&fesrUseBeacon=true&SAPEVENTQUEUE=${queue}`;
  }

  function buildSearchEventQueue(criteriaList, activeControls, dirtyFieldsSet) {
    const events = [];
    const currentIds = new Set(criteriaList.map((c) => c.controlId));

    // Explicitly clear all other known search input fields so switching search types (e.g. Phone -> Student ID)
    // never leaves a stale filter active on the SAP server!
    const allSearchInputIds = [
      activeControls.studentId,
      activeControls.telephone,
      activeControls.email,
      activeControls.anyName,
      activeControls.firstName,
      activeControls.lastName,
      ...(dirtyFieldsSet ? Array.from(dirtyFieldsSet) : []),
    ].filter(Boolean);

    const clearedIds = new Set();
    for (const fieldId of allSearchInputIds) {
      if (!currentIds.has(fieldId) && !clearedIds.has(fieldId)) {
        clearedIds.add(fieldId);
        events.push(
          `ComboBox_Change~E002Id~E004${fieldId}~E005Value~E004~E003~E002ResponseData~E004delta~E005EnqueueCardinality~E004single~E005Delay~E004full~E003~E002~E003`
        );
      }
    }
    if (dirtyFieldsSet) dirtyFieldsSet.clear();

    let lastControlId = activeControls.studentId || "WD80";
    let lastVal = "";

    for (const item of criteriaList) {
      const escapedVal = sapEscape(item.value);
      events.push(
        `ComboBox_Change~E002Id~E004${item.controlId}~E005Value~E004${escapedVal}~E003~E002ResponseData~E004delta~E005EnqueueCardinality~E004single~E005Delay~E004full~E003~E002~E003`
      );
      if (dirtyFieldsSet) dirtyFieldsSet.add(item.controlId);
      lastControlId = item.controlId;
      lastVal = item.value;
    }

    // Resize results table so SAP Web Dynpro does not paginate/virtualize large families to only 5 rows
    const tableId = (activeControls && activeControls.resultsTable) || "WD03F1";
    events.push(
      `SapTableCS_TableResize~E002Id~E004${tableId}~E005VisibleContentRowCount~E00450~E003~E002ResponseData~E004delta~E005EnqueueCardinality~E004single~E003~E002~E003`
    );

    events.push(
      `Button_Press~E002Id~E004${activeControls.searchBtn || "WD03C4"}~E003~E002ResponseData~E004delta~E005ClientAction~E004submit~E003~E002~E003`
    );

    const escapedFocusVal = sapEscape(lastVal);
    const valLen = String(lastVal).length;
    events.push(
      `Form_Request~E002Id~E004sap.client.SsrClient.form~E005Async~E004false~E005FocusInfo~E004~0040~007B~0022iSelectionStart~0022~003A0~002C~0022iSelectionEnd~0022~003A${valLen}~002C~0022iCursorPos~0022~003A0~002C~0022sValue~0022~003A~0022${escapedFocusVal}~0022~002C~0022sFocussedId~0022~003A~0022${lastControlId}~0022~002C~0022sApplyControlId~0022~003A~0022${lastControlId}~0022~007D~E005Hash~E004~E005DomChanged~E004false~E005IsDirty~E004true~E003~E002ResponseData~E004delta~E003~E002~E003`
    );

    return events.join("~E001");
  }

  function buildLinkActivateQueue(targetLinkId) {
    return `Link_Activate~E002Id~E004${targetLinkId}~E005Ctrl~E004false~E005Shift~E004false~E003~E002ResponseData~E004delta~E005ClientAction~E004submit~E003~E002~E003~E001Form_Request~E002Id~E004sap.client.SsrClient.form~E005Async~E004false~E005FocusInfo~E004~0040~007B~0022sFocussedId~0022~003A~0022${targetLinkId}~0022~007D~E005Hash~E004~E005DomChanged~E004false~E005IsDirty~E004false~E003~E002ResponseData~E004delta~E003~E002~E003`;
  }

  function buildBookingHistoryQueue(historyPopupId, bookingHistoryItemId, historyMenuBtn) {
    return `PopupMenu_Select~E002Id~E004${historyPopupId}~E005ItemId~E004${bookingHistoryItemId}~E005ConnectedControlId~E004${historyMenuBtn}~E005Checked~E004false~E005UserData~E004~E003~E002ResponseData~E004delta~E005ClientAction~E004submit~E003~E002~E003~E001Form_Request~E002Id~E004sap.client.SsrClient.form~E005Async~E004false~E005FocusInfo~E004~0040~007B~0022sFocussedId~0022~003A~0022${historyMenuBtn}~0022~007D~E005Hash~E004~E005DomChanged~E004false~E005IsDirty~E004false~E003~E002ResponseData~E004delta~E003~E002~E003`;
  }

  function buildNotesPanelQueue(panelStackId, notesPanelId) {
    const pid = notesPanelId || "WD09FB";
    const psid = panelStackId || "WD04BC";
    return `PanelStack_Select~E002Id~E004${psid}~E005PanelId~E004${pid}~E003~E002ResponseData~E004delta~E005ClientAction~E004submit~E003~E002~E003~E001Form_Request~E002Id~E004sap.client.SsrClient.form~E005Async~E004false~E005FocusInfo~E004~0040~007B~0022sFocussedId~0022~003A~0022${pid}-title~0022~002C~0022sSubControlHandle~0022~003A~0022title~0022~007D~E005Hash~E004~E005DomChanged~E004false~E005IsDirty~E004true~E003~E002ResponseData~E004delta~E003~E002~E003`;
  }

  // ---- Open a note's content (captured from live SAP: CellSelect → "Display note" → popup → Close) ----
  function buildNoteCellSelectQueue(tableId, cellId, focusId, rowIndex, colIndex) {
    return `SapTable_CellSelect~E002Id~E004${tableId}~E005CellId~E004${cellId}~E005CellType~E004SapTableCell~E005RowIndex~E004${rowIndex}~E005ColIndex~E004${colIndex}~E005RowUserData~E004~E005CellUserData~E004~E005AccessType~E004STANDARD~E003~E002ResponseData~E004delta~E005ClientAction~E004submit~E003~E002~E003~E001Form_Request~E002Id~E004sap.client.SsrClient.form~E005Async~E004false~E005FocusInfo~E004~0040~007B~0022iRowIndex~0022~003A${rowIndex}~002C~0022iColIndex~0022~003A${colIndex}~002C~0022sFocussedId~0022~003A~0022${focusId}~0022~002C~0022sApplyControlId~0022~003A~0022${tableId}~0022~007D~E005Hash~E004~E005DomChanged~E004false~E005IsDirty~E004false~E003~E002ResponseData~E004delta~E003~E002~E003`;
  }
  function buildButtonPressQueue(btnId) {
    return `Button_Press~E002Id~E004${btnId}~E003~E002ResponseData~E004delta~E005ClientAction~E004submit~E003~E002~E003~E001Form_Request~E002Id~E004sap.client.SsrClient.form~E005Async~E004false~E005FocusInfo~E004~0040~007B~0022sFocussedId~0022~003A~0022${btnId}~0022~007D~E005Hash~E004~E005DomChanged~E004false~E005IsDirty~E004false~E003~E002ResponseData~E004delta~E003~E002~E003`;
  }
  function buildPopupCloseQueue(popupId) {
    return `PopupWindow_Close~E002Id~E004${popupId}~E003~E002ResponseData~E004delta~E005ClientAction~E004submit~E003~E002~E003~E001Form_Request~E002Id~E004sap.client.SsrClient.form~E005Async~E004false~E005FocusInfo~E004~0040~007B~0022sFocussedId~0022~003A~0022${popupId}-close~0022~002C~0022sSubControlHandle~0022~003A~0022close~0022~007D~E005Hash~E004~E005DomChanged~E004false~E005IsDirty~E004false~E003~E002ResponseData~E004delta~E003~E002~E003`;
  }

  function extractSapInputDisplayText(el) {
    if (!el) return "";
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const direct = cleanSapCellText(el.value || (el.getAttribute && el.getAttribute("value")) || "");
      if (direct) return direct;
      const ls = (el.getAttribute && el.getAttribute("lsdata")) || "";
      if (ls) {
        for (const k of ["4", "5", "value", "1", "0"]) {
          const m = ls.match(new RegExp(`["']${k}["']\\s*:\\s*["']([^"']+)["']`, "i"));
          if (m && m[1]) {
            const cleaned = cleanSapCellText(decodeHtmlEntities(m[1]));
            if (cleaned && !/^(?:WD[0-9A-F]+|STANDARD|NONE|EDIT|TRUE|FALSE|SPACEBAR|\d+)$/i.test(cleaned)) {
              return cleaned;
            }
          }
        }
      }
      return cleanSapCellText(el.textContent || "");
    }
    const innerInp = el.querySelector && el.querySelector("input, textarea");
    if (innerInp) {
      const v = extractSapInputDisplayText(innerInp);
      if (v) return v;
    }
    return cleanSapCellText(el.textContent || "");
  }

  /** Finds the Notes table, each note's title cell and the "Display note" button in the Notes-panel response. */
  function findNoteControls(rawXml, vdomRoot) {
    const unescaped = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const dec = decodeHtmlEntities(unescaped);

    let tableId = null;
    let displayBtnId = null;
    const rows = [];

    // 1. Discover Display note button (attribute-order independent)
    const btnM =
      dec.match(/<[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="B"[^>]*\blsdata='[^']*?["']0["']\s*:\s*["']Display\s+note["']/i) ||
      dec.match(/<[^>]*\bct="B"[^>]*\bid="(WD[0-9A-F]+)"[^>]*\blsdata='[^']*?["']0["']\s*:\s*["']Display\s+note["']/i) ||
      dec.match(/<[^>]*\bid="(WD[0-9A-F]+)"[^>]*\btitle="Show\s+marked\s+note"/i) ||
      dec.match(/<span[^>]*\bid="(WD[0-9A-F]+)-caption"[^>]*>\s*Display\s+note\s*<\/span>/i);
    if (btnM) displayBtnId = btnM[1];

    // 2. DOM-based Notes table & rows discovery (handles ST, STCS, V_LIST, TDTITLE_E, and any attribute order)
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = dec;
    const searchRoots = [tempDiv, vdomRoot].filter(Boolean);

    for (const root of searchRoots) {
      if (!displayBtnId) {
        const btns = Array.from(root.querySelectorAll('[ct="B"][id^="WD"]'));
        const foundBtn = btns.find((b) => /Display\s+note|Show\s+marked\s+note/i.test(`${b.textContent || ""} ${b.getAttribute("title") || ""} ${b.getAttribute("lsdata") || ""}`));
        if (foundBtn) displayBtnId = foundBtn.getAttribute("id");
      }

      if (rows.length === 0) {
        // CRITICAL: Only match actual SAP data tables (ct="ST" or ct="STCS" or -mrss-cont-none-content),
        // NEVER outer MatrixLayout (ct="ML") or ScrollContainer (ct="SC") wrapper tables!
        const tables = Array.from(
          root.querySelectorAll('table[ct="ST"][id^="WD"], table[ct="STCS"][id^="WD"], table[id$="-mrss-cont-none-content"]')
        );
        for (const tbl of tables) {
          const tId = tbl.getAttribute("id") || "";
          if (/-r$|-mrss-hdr/i.test(tId)) continue;
          const ctAttr = (tbl.getAttribute("ct") || "").toUpperCase();
          if (ctAttr === "ML" || ctAttr === "SC") continue;
          const tblHtml = tbl.outerHTML || "";
          const isNotesTbl =
            /TDTITLE|NOTE_TITLE|Type\s+of\s+note|Note\s+Title|CREATED_ON/i.test(tblHtml) ||
            /"[01]"\s*:\s*"Notes"/i.test(tbl.getAttribute("lsdata") || "");
          if (!isNotesTbl) continue;

          // Exclude the top Holds summary table ("Active hold" / "Status" / "OLC ( 1 )")
          if (/LOCK_ALL_FG|Active\s+hold/i.test(tblHtml) && !/Note\s+Title|TDTITLE/i.test(tblHtml)) continue;

          const baseTblId = tId.replace(/-mrss-cont-(?:none|left)-content$/i, "");
          const dataRows = Array.from(tbl.querySelectorAll('tr[rr], tr[id*="-Row-"]')).filter((tr) => {
            if (tr.querySelector("th, [role='columnheader']")) return false;
            if (tr.closest("th, thead, [role='columnheader'], td[subct='STC']")) return false;
            const rr = tr.getAttribute("rr");
            if (rr !== null && parseInt(rr, 10) < 1) return false;
            return true;
          });

          let validRowCounter = 0;
          dataRows.forEach((tr) => {
            const directStc = Array.from(tr.querySelectorAll(':scope > td[subct="STC"]'));
            const tds = directStc.length >= 2 ? directStc : Array.from(tr.children).filter((el) => el.tagName === "TD");
            if (tds.length < 2) return;
            const rrAttr = tr.getAttribute("rr");
            validRowCounter += 1;
            const rowIndex = rrAttr !== null && parseInt(rrAttr, 10) > 0 ? parseInt(rrAttr, 10) : validRowCounter;

            const cellValues = tds.map((td) => extractSapInputDisplayText(td));
            const dateTdIdx = cellValues.findIndex((v) => /^\d{2}\.\d{2}\.\d{4}$/.test(v));
            const createdOn = dateTdIdx >= 0 ? cellValues[dateTdIdx] : "";

            // Locate the Note Title cell (prefer TDTITLE / NOTE_TITLE / cell right before Created On date)
            let titleTd =
              tds.find((td) => /TDTITLE|NOTE_TITLE/i.test(td.innerHTML || "")) ||
              null;
            if (!titleTd && dateTdIdx >= 1) {
              titleTd = tds[dateTdIdx - 1];
            }
            if (!titleTd && tds.length >= 3) titleTd = tds[2];
            if (!titleTd) return;

            const cellId = titleTd.getAttribute("id") || "";
            const titleText = extractSapInputDisplayText(titleTd);
            if (!cellId || !titleText || /^empty$/i.test(titleText)) return;
            if (rows.some((r) => r.cellId === cellId)) return;

            const ownerSt = tr.closest('table[ct="ST"][id^="WD"], table[ct="STCS"][id^="WD"]');
            const exactRowTableId = (ownerSt && ownerSt.getAttribute("id")) || baseTblId;

            const ccAttr = titleTd.getAttribute("cc");
            const colIndex = ccAttr !== null ? Number(ccAttr) : Math.max(1, tds.indexOf(titleTd));
            const innerFocus = titleTd.querySelector('[id^="WD"][ct="TV"], input[id^="WD"], span[id^="WD"]:not([id$="-r"])');
            const focusId = (innerFocus && innerFocus.getAttribute("id")) || cellId;

            if (!tableId) tableId = exactRowTableId;
            rows.push({
              tableId: exactRowTableId,
              cellId,
              colIndex,
              focusId,
              title: titleText,
              createdOn,
              dateNum: parseSapDateToNum(createdOn),
              rowIndex,
            });
          });

          if (rows.length > 0 && tableId) break;
        }
      }
    }

    // Sort newest notes first so recent OLC/Advising notes are always read first even if student has many notes
    rows.sort((a, b) => {
      const dDiff = (b.dateNum || 0) - (a.dateNum || 0);
      if (dDiff !== 0) return dDiff;
      return (b.rowIndex || 0) - (a.rowIndex || 0);
    });

    return { tableId, displayBtnId, rows };
  }

  /** Extracts the note body and popup window id from the "Display note" response. */
  function parseNotePopup(rawXml) {
    const unescaped = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const dec = decodeHtmlEntities(unescaped);
    const popContM = dec.match(/<div[^>]*\bid="(WDWL\d+)_POP_CONT"[^>]*>([\s\S]*?)<\/div>/i);
    const popAnyM = dec.match(/id="(WDWL\d+)(?:_POP_CONT|-r)?"/i);
    const popupId = (popContM && popContM[1]) || (popAnyM && popAnyM[1]) || "WDWL1";

    const collected = [];
    // 1. Standard <textarea> elements (inner text, value attribute, or lsdata)
    const popDiv = document.createElement("div");
    popDiv.innerHTML = dec;
    const popScope = popDiv.querySelector('[id^="WDWL"]') || popDiv;

    Array.from(popScope.querySelectorAll("textarea, [ct='TE']")).forEach((ta) => {
      const txt = extractSapInputDisplayText(ta);
      if (txt && !collected.includes(txt)) collected.push(txt);
    });

    // 2. SAP FormattedTextView / multiline textbox / Note: label target if no textarea matched
    if (collected.length === 0) {
      const candidates = Array.from(popScope.querySelectorAll('[ct="FTV"], [data-hint*="TEXT"], [role="textbox"][aria-multiline="true"]'));
      candidates.forEach((el) => {
        const val = extractSapInputDisplayText(el);
        if (val && !collected.includes(val)) collected.push(val);
      });
      if (collected.length === 0) {
        const noteLbl = Array.from(popScope.querySelectorAll('label, [ct="L"]')).find((l) => /^Note\s*:?$/i.test(cleanSapCellText(l.textContent || "")));
        if (noteLbl) {
          const fId = noteLbl.getAttribute("for") || noteLbl.getAttribute("f");
          const target = fId ? popScope.querySelector(`[id="${CSS.escape(fId)}"]`) : null;
          if (target) {
            const val = extractSapInputDisplayText(target);
            if (val) collected.push(val);
          }
        }
      }
    }

    const popupOpened = Boolean(
      collected.length > 0 ||
      (popContM && popContM[2] && popContM[2].trim().length > 0) ||
      /openDivPopup/i.test(dec) ||
      (/<div[^>]*\bid="WDWL\d+"[^>]*\bct="PW"/i.test(dec) && !/<div id="WDWL\d+_POP_CONT"[^>]*>\s*<\/div>/i.test(dec))
    );

    return { popupId, popupOpened, text: collected.join("\n") };
  }

  /** A note title that already tells us the level (or No Level) does not need to be opened unless we want its body. */
  function titleRevealsLevel(title) {
    return /no\s*level|\bbeg(?:inner)?\s*[a-e]\b|\b[ABC][1-2](?:\.[12])?\b|primary\s*plus|starter\s*[ab]|secondary\s*plus|\b(?:pp|up|lp)\s*[1-6]\b|fail|راسب|ساقط/i.test(title || "");
  }

  function applySapDeltaUpdates(xmlOrHtml, vdomContainer) {
    const text = String(xmlOrHtml || "");
    const updatedIds = [];

    if (text.includes("<html") || text.includes("sap.client.SsrClient.form")) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(text, "text/html");
      if (doc && doc.body) {
        vdomContainer.innerHTML = doc.body.innerHTML;
      }
    }

    const controlRegex =
      /<(?:control-update|window-update|content-update)\s+[^>]*id="([^"]+)"[^>]*>[\s\S]*?<!\[CDATA\[([\s\S]*?)\]\]>[\s\S]*?<\/(?:control-update|window-update|content-update)>/gi;
    let match;
    while ((match = controlRegex.exec(text)) !== null) {
      const targetId = match[1];
      const htmlContent = match[2];
      updatedIds.push(targetId);

      const isPartial = match[0].includes('updateMethod="PARTIAL"');
      const existing = vdomContainer.querySelector(`[id="${CSS.escape(targetId)}"]`);
      if (existing) {
        const temp = document.createElement("div");
        temp.innerHTML = htmlContent;
        if (isPartial) {
          // If this is a PARTIAL SapTableCS fragment update, merge/replace rows cleanly by ID (preserving hpm="left"/"none")
          const newTbodies = Array.from(temp.querySelectorAll("tbody"));
          const newRows = Array.from(temp.querySelectorAll("tr"));
          if (newRows.length > 0) {
            newRows.forEach((tr) => {
              const rId = tr.getAttribute("id");
              if (rId) {
                const prevRow = vdomContainer.querySelector(`[id="${CSS.escape(rId)}"]`);
                if (prevRow) {
                  prevRow.replaceWith(tr);
                  return;
                }
              }
              const hpm = (tr.parentElement && tr.parentElement.getAttribute("hpm")) || "";
              const targetTbody =
                (hpm && existing.querySelector(`tbody[hpm="${hpm}"]`)) ||
                (rId && rId.includes("-mrss-cont-left-") && existing.querySelector(`[id$="-mrss-cont-left-content"] tbody`)) ||
                (rId && rId.includes("-mrss-cont-none-") && existing.querySelector(`[id$="-mrss-cont-none-content"] tbody`)) ||
                existing.querySelector(`[id$="-mrss-cont-none-content"] tbody`) ||
                existing.querySelector("tbody") ||
                existing;
              targetTbody.appendChild(tr);
            });
          } else if (newTbodies.length > 0) {
            newTbodies.forEach((tb) => existing.appendChild(tb));
          } else {
            existing.appendChild(temp.firstElementChild || temp);
          }
        } else if (temp.firstElementChild) {
          existing.replaceWith(temp.firstElementChild);
        } else {
          existing.innerHTML = htmlContent;
        }
      } else {
        const wrapper = document.createElement("div");
        wrapper.setAttribute("data-delta-id", targetId);
        wrapper.innerHTML = htmlContent;
        vdomContainer.appendChild(wrapper);
      }
    }

    if (updatedIds.length === 0 && text.includes("<![CDATA[")) {
      const cdataRegex = /<!\[CDATA\[([\s\S]*?)\]\]>/g;
      let cm;
      while ((cm = cdataRegex.exec(text)) !== null) {
        const chunk = cm[1];
        if (chunk.includes("<div") || chunk.includes("<table") || chunk.includes("<span")) {
          const wrapper = document.createElement("div");
          wrapper.innerHTML = chunk;
          vdomContainer.appendChild(wrapper);
        }
      }
    }

    return updatedIds;
  }

  function discoverSearchControls(vdom, rawXml) {
    const controls = { ...DEFAULT_CONTROLS };
    if (!vdom && !rawXml) return controls;

    if (vdom) {
      const buttons = vdom.querySelectorAll('[ct="B"], button, [role="button"]');
      buttons.forEach((btn) => {
        const txt = cleanSapCellText(
          btn.textContent || btn.getAttribute("title") || btn.getAttribute("aria-label") || ""
        );
        const id = btn.getAttribute("id");
        if (!id) return;
        if (/^Search$/i.test(txt)) controls.searchBtn = id;
        if (/^Clear Entries$/i.test(txt)) controls.clearBtn = id;
        if (/^Reset to Default$/i.test(txt)) controls.resetBtn = id;
      });

      const titledInputs = vdom.querySelectorAll('input[id^="WD"][title]');
      titledInputs.forEach((inp) => {
        const id = inp.getAttribute("id");
        const title = cleanSapCellText(inp.getAttribute("title") || "");
        if (!id || !title) return;
        if (/^Student ID number$/i.test(title)) controls.studentId = id;
        else if (/^First Name$/i.test(title)) controls.firstName = id;
        else if (/^Last Name$/i.test(title)) controls.lastName = id;
        else if (/^First or last name$/i.test(title)) controls.anyName = id;
        else if (/^E-Mail Address$/i.test(title)) controls.email = id;
        else if (/^Telephone$/i.test(title)) controls.telephone = id;
      });

      const tbl = vdom.querySelector('table[ct="STCS"], table[data-hint*="DYNAMIC_TABLE"], table[crc]');
      if (tbl && tbl.id) controls.resultsTable = tbl.id;
    }

    // Also parse directly from latest rawXml so new dynamic WD IDs override any stale DOM nodes
    if (rawXml) {
      const decoded = decodeHtmlEntities(String(rawXml));
      const btnRe = /id="(WD[0-9A-F]+)"[^>]*ct="B"[^>]*lsdata='\{[^']*?"0"\s*:\s*"([^"]+)"/gi;
      let bm;
      while ((bm = btnRe.exec(decoded)) !== null) {
        const id = bm[1];
        const label = cleanSapCellText(bm[2]);
        if (/^Search$/i.test(label)) controls.searchBtn = id;
        else if (/^Clear Entries$/i.test(label)) controls.clearBtn = id;
        else if (/^Reset to Default$/i.test(label)) controls.resetBtn = id;
      }

      const inpRe = /<input[^>]+id="(WD[0-9A-F]+)"[^>]+title="([^"]+)"/gi;
      let im;
      while ((im = inpRe.exec(decoded)) !== null) {
        const id = im[1];
        const title = cleanSapCellText(im[2]);
        if (/^Student ID number$/i.test(title)) controls.studentId = id;
        else if (/^First Name$/i.test(title)) controls.firstName = id;
        else if (/^Last Name$/i.test(title)) controls.lastName = id;
        else if (/^First or last name$/i.test(title)) controls.anyName = id;
        else if (/^E-Mail Address$/i.test(title)) controls.email = id;
        else if (/^Telephone$/i.test(title)) controls.telephone = id;
      }

      const tblM = decoded.match(/id="(WD[0-9A-F]+)"[^>]+(?:ct="STCS"|data-hint="[^"]*DYNAMIC_TABLE)/i);
      if (tblM) controls.resultsTable = tblM[1];
    }

    return controls;
  }

  function parseSearchResults(vdom, rawXml, existingStudents = []) {
    const students = Array.isArray(existingStudents) ? [...existingStudents] : [];
    const seenStudentNums = new Set(students.map((s) => s.studentNumber));
    const decodedXml = decodeHtmlEntities(rawXml || "");

    const allLinks = Array.from(
      vdom.querySelectorAll('[ct="LN"], a[id^="WD"], span[id^="WD"][lsevents*="Link_Activate"]')
    );

    allLinks.forEach((linkEl) => {
      const linkText = cleanSapCellText(linkEl.textContent || "");
      const linkId = linkEl.getAttribute("id");
      if (!linkId) return;

      if (/^\d{7,12}$/.test(linkText)) {
        const tr = linkEl.closest("tr");
        if (!tr) return;

        const stcCells = Array.from(tr.querySelectorAll('td[subct="STC"]'));
        const cells = (stcCells.length > 0 ? stcCells : Array.from(tr.querySelectorAll("td"))).map((td) =>
          cleanSapCellText(td.textContent || "")
        );

        const studentIdx = cells.findIndex((c) => c === linkText);

        let bpNumber = "";
        let studentNumber = linkText;
        let firstName = "";
        let lastName = "";
        let dob = "";
        let email = "";
        let country = "";
        let teachingCentre = "";
        let courseHold = "";

        if (studentIdx >= 0) {
          bpNumber = cells[studentIdx - 1] || "";
          firstName = cells[studentIdx + 1] || "";
          lastName = cells[studentIdx + 2] || "";
          dob = cells[studentIdx + 3] || "";
          email = cells[studentIdx + 4] || "";
          country = cells[studentIdx + 5] || "";
          teachingCentre = cells[studentIdx + 6] || "";
          courseHold = cells[studentIdx + 7] || "";
        } else {
          cells.forEach((c) => {
            if (/^\d{2}\.\d{2}\.\d{4}$/.test(c) && !dob) dob = c;
            else if (c.includes("@") && !email) email = c;
            else if (/^\d{7,10}$/.test(c) && c !== studentNumber && !bpNumber) bpNumber = c;
          });
        }

        if (!seenStudentNums.has(studentNumber)) {
          seenStudentNums.add(studentNumber);
          const fName = formatStudentName(firstName);
          const lName = formatStudentName(lastName);
          const full = formatStudentName(`${firstName} ${lastName}`.trim());
          students.push({
            linkId,
            bpNumber,
            studentNumber,
            firstName: fName,
            lastName: lName,
            fullName: full,
            rawFullName: `${firstName} ${lastName}`.trim(),
            dob,
            email,
            country,
            teachingCentre,
            courseHold,
          });
        }
      }
    });

    // Fallback or supplementary extraction via SAP WebAssistant tags in rawXml
    if (decodedXml) {
      const linkRegex = /<a[^>]+id="([A-Za-z0-9_]+)"[^>]+ct="LN"[^>]+lsdata='\{[^']*?"1":"(0061\d{6}|\d{7,10})"[^']*?\}'/gi;
      let lm;
      while ((lm = linkRegex.exec(decodedXml)) !== null) {
        const linkId = lm[1];
        const studentNumber = lm[2];

        const existing = students.find((s) => s.studentNumber === studentNumber);
        if (existing && existing.fullName) continue;

        const pre = decodedXml.slice(0, lm.index);
        let trStart = pre.lastIndexOf("<tr");
        if (trStart < 0) trStart = Math.max(0, lm.index - 500);
        let trEnd = decodedXml.indexOf("</tr>", lm.index);
        if (trEnd < 0) trEnd = Math.min(decodedXml.length, lm.index + 12000);
        const rowSnippet = decodedXml.slice(trStart, trEnd + 5);

        const getField = (fName) => {
          const m = rowSnippet.match(new RegExp(fName + '[\\s\\S]*?>([^<]+)<\\/span>', 'i'));
          return m ? cleanSapCellText(m[1]) : "";
        };

        const vorna = getField("VORNA_FPM_CE");
        const nachn = getField("NACHN_FPM_CE");
        const fullName = `${vorna} ${nachn}`.trim();
        const formattedFull = formatStudentName(fullName);
        const dob = getField("GBDAT_FPM_CE") || (rowSnippet.match(/(\d{2}\.\d{2}\.\d{4})/) || [])[1] || "";
        const email = getField("EMAIL_FPM_CE") || (rowSnippet.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/) || [])[1] || "";
        const teachingCentre = getField("MASTER_INST_FPM_CE");
        const country = getField("NATIO_FPM_CE");

        if (existing) {
          if (!existing.fullName && fullName) {
            existing.fullName = formattedFull;
            existing.rawFullName = fullName;
            existing.firstName = formatStudentName(vorna);
            existing.lastName = formatStudentName(nachn);
          }
          if (!existing.dob && dob) existing.dob = dob;
          if (!existing.email && email) existing.email = email;
          if (!existing.teachingCentre && teachingCentre) existing.teachingCentre = teachingCentre;
          if (!existing.country && country) existing.country = country;
        } else {
          seenStudentNums.add(studentNumber);
          students.push({
            linkId,
            bpNumber: "",
            studentNumber,
            firstName: formatStudentName(vorna),
            lastName: formatStudentName(nachn),
            fullName: formattedFull,
            rawFullName: fullName,
            dob,
            email,
            country,
            teachingCentre,
            courseHold: "",
          });
        }
      }
    }

    return students;
  }

  function parseStudentDetailScreen(vdom, rawXml) {
    const unescapedXml = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const decodedXml = decodeHtmlEntities(unescapedXml);
    const fullText = cleanSapCellText(vdom.textContent || "");

    let headerTitle = "";
    let studentIdFromHeader = "";
    let nameFromHeader = "";
    let levelFromHeader = "";

    const headerMatch = (decodedXml + " " + fullText).match(
      /Show\s+student:\s*([^,<"\r\n]+)(?:,\s*([^,<"\r\n]+))?(?:,\s*([^<"\r\n]+))?/i
    );
    if (headerMatch) {
      headerTitle = headerMatch[0].trim();
      studentIdFromHeader = (headerMatch[1] || "").trim();
      nameFromHeader = (headerMatch[2] || "").trim();
      levelFromHeader = (headerMatch[3] || "").trim();
    }

    const fields = {};

    const titledInputs = Array.from(vdom.querySelectorAll("input[title]"));
    titledInputs.forEach((inp) => {
      const t = cleanSapCellText(inp.getAttribute("title") || "");
      const v = cleanSapCellText(inp.value || inp.getAttribute("value") || "");
      if (t && (v || !(t in fields))) {
        fields[t] = v;
      }
    });

    const inputRegex = /<input[^>]+title="([^"]+)"[^>]+value="([^"]*)"/gi;
    let im;
    while ((im = inputRegex.exec(decodedXml)) !== null) {
      const t = cleanSapCellText(im[1]);
      const v = cleanSapCellText(im[2]);
      if (t && (v || !(t in fields))) {
        fields[t] = v;
      }
    }

    const labels = Array.from(vdom.querySelectorAll("label, [ct='L']"));
    labels.forEach((lbl) => {
      const rawLabel = cleanSapCellText((lbl.textContent || "").replace(/[*:\u00a0]/g, ""));
      if (!rawLabel || rawLabel.length > 60) return;

      let val = "";
      const forId = lbl.getAttribute("for") || lbl.getAttribute("f");
      if (forId) {
        const targetEl = vdom.querySelector(`[id="${CSS.escape(forId)}"]`);
        if (targetEl) {
          if (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA") {
            val = targetEl.value || targetEl.getAttribute("value") || "";
          } else {
            const innerInput = targetEl.querySelector("input, textarea");
            val = innerInput
              ? innerInput.value || innerInput.getAttribute("value") || ""
              : targetEl.getAttribute("value") || targetEl.textContent || "";
          }
        }
      }

      val = cleanSapCellText(val);
      if (rawLabel && (val || !(rawLabel in fields))) {
        fields[rawLabel] = val;
      }
    });

    const notesAndHolds = [];
    const rawNotesList = [];

    // 1. Textarea / Note text edits
    const textEdits = Array.from(vdom.querySelectorAll("textarea, [ct='TEXTEDIT'], div[id*='Note'], div[id*='note']"));
    textEdits.forEach((te) => {
      const val = cleanSapCellText(te.value || te.textContent || "");
      if (val && val.length > 2 && !rawNotesList.includes(val)) {
        rawNotesList.push(val);
      }
    });

    // 2. Table notes & holds (strictly exclude nested layout tables inside <th> column headers or <td> cells!)
    const hdrTables = Array.from(vdom.querySelectorAll('table[id$="-mrss-hdr-none-content"], table'));
    hdrTables.forEach((hdrTbl) => {
      if (hdrTbl.closest("th, [role='columnheader'], td[subct='STC']")) return;
      const headers = Array.from(hdrTbl.querySelectorAll("th, [role='columnheader']")).map((h) =>
        cleanSapCellText(h.textContent || "")
      );
      if (headers.some((h) => /Note|Hold|Comment|Remark|Text/i.test(h))) {
        const baseId = (hdrTbl.getAttribute("id") || "").replace(/-mrss-hdr-none-content$/, "");
        const contTbl = baseId
          ? vdom.querySelector(`[id="${CSS.escape(baseId + "-mrss-cont-none-content")}"]`) || hdrTbl
          : hdrTbl;
        if (!contTbl) return;

        const rows = Array.from(contTbl.querySelectorAll('tr[rr], tr[id*="-Row-"], tbody > tr'));
        rows.forEach((r) => {
          if (r.querySelector("th, [role='columnheader']")) return;
          if (r.closest("th, thead, [role='columnheader'], td[subct='STC']")) return;
          if (r.getAttribute("rt") === "2") return;
          const stcCells = Array.from(r.querySelectorAll(':scope > td[subct="STC"]'));
          const rawTds = stcCells.length > 0 ? stcCells : Array.from(r.children).filter((el) => el.tagName === "TD");
          if (rawTds.length === 0) return;
          const cells = rawTds.map((td) => {
            const cb = td.querySelector("input[type='checkbox'], [role='checkbox'], [ct='CBX'], [ct='C']");
            if (cb) {
              const ls = cb.getAttribute("lsdata") || "";
              const checked =
                cb.checked ||
                cb.getAttribute("aria-checked") === "true" ||
                cb.classList.contains("lsCB--checked") ||
                cb.classList.contains("lsCheckBox--checked") ||
                /"0"\s*:\s*true/i.test(ls);
              return checked ? "Active Hold" : "No Hold";
            }
            return extractSapInputDisplayText(td);
          });
          const nonEmpty = cells.filter(Boolean);
          if (nonEmpty.length > 0 && !nonEmpty.every((c) => c === "No Hold")) {
            const rowStr = nonEmpty.join(" • ");
            if (!notesAndHolds.includes(rowStr)) notesAndHolds.push(rowStr);
            if (!rawNotesList.includes(rowStr)) rawNotesList.push(rowStr);
          }
        });
      }
    });

    // 3. Smart level detection from notes (e.g. A0 / Beg A)
    let detectedLevelFromNotes = null;
    const combinedNotesStr = rawNotesList.join(" ").toLowerCase();
    if (combinedNotesStr.includes("a0") || combinedNotesStr.includes("a 0") || combinedNotesStr.includes("beginner a") || combinedNotesStr.includes("beg a") || combinedNotesStr.includes("beg-a")) {
      detectedLevelFromNotes = "Beginner A (A0)";
    } else if (combinedNotesStr.includes("beginner b") || combinedNotesStr.includes("beg b") || combinedNotesStr.includes("beg-b")) {
      detectedLevelFromNotes = "Beginner B";
    } else if (combinedNotesStr.includes("beginner c") || combinedNotesStr.includes("beg c")) {
      detectedLevelFromNotes = "Beginner C";
    } else if (combinedNotesStr.includes("beginner d") || combinedNotesStr.includes("beg d")) {
      detectedLevelFromNotes = "Beginner D";
    } else if (combinedNotesStr.includes("beginner e") || combinedNotesStr.includes("beg e")) {
      detectedLevelFromNotes = "Beginner E";
    }

    let historyPopupId = null;
    let bookingHistoryItemId = null;
    let historyMenuBtn = null;

    const histBtnMatch =
      decodedXml.match(
        /id="(WD[0-9A-F]+)"[^>]*ct="B"[^>]*lsdata='[^']*["']0["']\s*:\s*["']History["'][^']*["']15["']\s*:\s*["'](WD[0-9A-F]+)["']/i
      ) ||
      decodedXml.match(
        /ct="B"[^>]*id="(WD[0-9A-F]+)"[^>]*lsdata='[^']*["']0["']\s*:\s*["']History["'][^']*["']15["']\s*:\s*["'](WD[0-9A-F]+)["']/i
      ) ||
      decodedXml.match(
        /id="(WD[0-9A-F]+)"[^>]*ct="B"[^>]*lsdata='[^']*["']15["']\s*:\s*["'](WD[0-9A-F]+)["'][^']*["']0["']\s*:\s*["']History["']/i
      );
    if (histBtnMatch) {
      historyMenuBtn = histBtnMatch[1];
      historyPopupId = histBtnMatch[2];
    }

    const bookingItemMatch =
      decodedXml.match(/<tr[^>]*ct="POMNI"[^>]*lsdata='[^']*Booking\s+history[^']*'[^>]*id="(WD[0-9A-F]+)"/i) ||
      decodedXml.match(/<tr[^>]*id="(WD[0-9A-F]+)"[^>]*ct="POMNI"[^>]*lsdata='[^']*Booking\s+history/i) ||
      decodedXml.match(/<tr[^>]*id="(WD[0-9A-F]+)"[^>]*aria-label="Booking\s+history"/i) ||
      decodedXml.match(/<tr[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="POMNI"[^>]*>[\s\S]{0,450}?Booking\s+history/i);

    if (bookingItemMatch) {
      bookingHistoryItemId = bookingItemMatch[1];
      if (!histBtnMatch) {
        const beforeText = decodedXml.slice(0, bookingItemMatch.index);
        const pomnMatches = Array.from(beforeText.matchAll(/<table[^>]*id="(WD[0-9A-F]+)"[^>]*ct="POMN"/gi));
        if (pomnMatches.length > 0) {
          historyPopupId = pomnMatches[pomnMatches.length - 1][1];
        }
        const hexNum = parseInt(bookingHistoryItemId.replace(/^WD/, ""), 16);
        if (!isNaN(hexNum)) {
          historyMenuBtn = "WD" + (hexNum - 1).toString(16).toUpperCase().padStart(4, "0");
        }
      }
    }

    // DOM fallback on cumulative vdom (catches cases where rawXml was partial or lsdata order differed)
    if (vdom && (!bookingHistoryItemId || !historyPopupId || !historyMenuBtn)) {
      if (!historyMenuBtn || !historyPopupId) {
        const btns = Array.from(vdom.querySelectorAll('[ct="B"][id^="WD"]'));
        const histBtn = btns.find((b) => /\bHistory\b/i.test(b.textContent || b.getAttribute("lsdata") || ""));
        if (histBtn) {
          if (!historyMenuBtn) historyMenuBtn = histBtn.getAttribute("id");
          const ls = histBtn.getAttribute("lsdata") || "";
          const popM = ls.match(/["']15["']\s*:\s*["'](WD[0-9A-F]+)["']/i);
          if (popM && !historyPopupId) historyPopupId = popM[1];
        }
      }
      if (!bookingHistoryItemId) {
        const pomniRows = Array.from(vdom.querySelectorAll('tr[ct="POMNI"][id^="WD"]'));
        const histRow = pomniRows.find((tr) =>
          /Booking\s+history/i.test(`${tr.textContent || ""} ${tr.getAttribute("lsdata") || ""} ${tr.getAttribute("aria-label") || ""}`)
        );
        if (histRow) {
          bookingHistoryItemId = histRow.getAttribute("id");
          if (!historyPopupId) {
            const parentPomn = histRow.closest('table[ct="POMN"][id^="WD"]');
            if (parentPomn) historyPopupId = parentPomn.getAttribute("id");
          }
          if (!historyMenuBtn && bookingHistoryItemId) {
            const hexNum = parseInt(bookingHistoryItemId.replace(/^WD/, ""), 16);
            if (!isNaN(hexNum)) {
              historyMenuBtn = "WD" + (hexNum - 1).toString(16).toUpperCase().padStart(4, "0");
            }
          }
        }
      }
    }

    historyPopupId = historyPopupId || DEFAULT_CONTROLS.historyPopupId;
    bookingHistoryItemId = bookingHistoryItemId || DEFAULT_CONTROLS.bookingHistoryItemId;
    historyMenuBtn = historyMenuBtn || DEFAULT_CONTROLS.historyMenuBtn;

    const backToSearchMatch =
      decodedXml.match(/id="(WD[0-9A-F]+)"[^>]*ct="B"[^>]*lsdata='[^']*"0"\s*:\s*"Back\s+to\s+search"/i) ||
      decodedXml.match(/ct="B"[^>]*id="(WD[0-9A-F]+)"[^>]*lsdata='[^']*"0"\s*:\s*"Back\s+to\s+search"/i);
    const backToSearchBtn = backToSearchMatch ? backToSearchMatch[1] : null;

    const regBtnMatch =
      decodedXml.match(/id="(WD[0-9A-F]+)"[^>]*ct="B"[^>]*lsdata='[^']*"0"\s*:\s*"Registration"/i) ||
      decodedXml.match(/ct="B"[^>]*id="(WD[0-9A-F]+)"[^>]*lsdata='[^']*"0"\s*:\s*"Registration"/i);
    const registrationBtn = regBtnMatch ? regBtnMatch[1] : "WD0A50";

    const dob = fields["Date of Birth"] || fields["Date of birth"] || "";

    const rawFull = nameFromHeader || `${fields["First Name"] || ""} ${fields["Last Name"] || ""}`.trim();
    const formattedFull = formatStudentName(rawFull);

    return {
      headerTitle,
      studentId: studentIdFromHeader,
      fullName: formattedFull,
      rawFullName: rawFull,
      outsideLevel: (levelFromHeader || fields["Recommended academic level"] || fields["Qualification"] || "").trim(),
      levelFromHeader,
      level: (levelFromHeader || fields["Recommended academic level"] || fields["Qualification"] || "No level assigned").trim(),
      detectedLevelFromNotes: null,
      rawNotesList,
      dob,
      firstName: formatStudentName(fields["First Name"] || ""),
      lastName: formatStudentName(fields["Last Name"] || ""),
      language: fields["Communication lang."] || "",
      country: fields["Country"] || "",
      phonePrefix: fields["Mobile phone prefix"] || "",
      phone: fields["Mobile phone"] || "",
      email: fields["Standard E-mail address"] || fields["E-Mail Address"] || "",
      notesAndHolds,
      menuIds: {
        historyPopupId,
        bookingHistoryItemId,
        historyMenuBtn,
        backToSearchBtn,
        registrationBtn,
      },
    };
  }

  function parseNotesScreen(vdom, rawXml) {
    const unescaped = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const decodedXml = decodeHtmlEntities(unescaped);

    const backBtnM =
      decodedXml.match(/id="(WD[0-9A-F]+)"[^>]*ct="B"[^>]*lsdata='\{[^']*?"0"\s*:\s*"Back"/i) ||
      decodedXml.match(/ct="B"[^>]*id="(WD[0-9A-F]+)"[^>]*lsdata='\{[^']*?"0"\s*:\s*"Back"/i);
    const backFromHistoryBtn = backBtnM ? backBtnM[1] : null;

    const notesList = [];
    const rawNotesList = [];

    function addNote(type, title, date, author, text = "") {
      const cleanTitle = cleanSapCellText(title || "").trim();
      if (!cleanTitle || /^empty$/i.test(cleanTitle) || /^no\s*data\s*available$/i.test(cleanTitle)) return;
      // Do not allow advisor usernames or raw dates to become note titles
      if (/^[A-Za-z0-9_]{3,16}$/.test(cleanTitle) && (cleanTitle === author || /^(?:MNASSER|FSADEK|RCHERUKUPALL|FELGENDY|YELNAGGAR)$/i.test(cleanTitle))) return;
      if (/^\d{2}\.\d{2}\.\d{4}$/.test(cleanTitle)) return;
      if (/^to\s*select/i.test(cleanTitle) || /^content\s*of\s*list$/i.test(cleanTitle)) return;

      const cleanType = cleanSapCellText(type || "General note").trim() || "General note";
      const cleanDate = cleanSapCellText(date || "").trim();
      const cleanAuthor = cleanSapCellText(author || "").trim();

      const key = `${cleanTitle}|${cleanDate}`;
      if (notesList.some((n) => `${n.title}|${n.createdOn}` === key)) return;

      const det = detectLevelFromNotesText(`${cleanTitle} ${text || ""}`);
      notesList.push({
        type: cleanType,
        title: cleanTitle,
        createdOn: cleanDate,
        createdBy: cleanAuthor,
        text: text || cleanTitle,
        detectedLevel: det.detectedLevel,
        isNoLevel: det.isNoLevel,
        dateNum: parseSapDateToNum(cleanDate),
      });
      rawNotesList.push([cleanType, cleanTitle, cleanDate, cleanAuthor].filter(Boolean).join(" • "));
    }

    // 1. Table row-based extraction from decoded XML (isolated from stale VDOM nodes)
    const tempContainer = document.createElement("div");
    tempContainer.innerHTML = decodedXml;
    const searchRoots = [tempContainer];

    searchRoots.forEach((root) => {
      const rows = Array.from(root.querySelectorAll("tr"));
      rows.forEach((tr) => {
        if (tr.querySelector("th, [role='columnheader']")) return;
        const trHtml = tr.outerHTML || "";
        // Skip top Holds summary rows ("Active hold" / "LOCK_ALL_FG") that don't belong to the Notes list
        if (/LOCK_ALL_FG|STATE_EC/i.test(trHtml)) return;
        const cellEls = Array.from(tr.querySelectorAll('td[subct="STC"], td[id^="WD"]'));
        if (cellEls.length < 2) return;
        const cells = cellEls.map((td) => extractSapInputDisplayText(td).trim());

        // Find date column (Created On)
        const dateIdx = cells.findIndex((c) => /^\d{2}\.\d{2}\.\d{4}$/.test(c));
        if (dateIdx >= 2) {
          // Standard SAP Notes Table layout:
          // [0] checkbox, [1] Type of note (ComboBox lsdata), [2] Note Title, [3] Created On, [4] Created By
          const type = cells[dateIdx - 2] || "General note";
          const title = cells[dateIdx - 1];
          const date = cells[dateIdx];
          const author = cells[dateIdx + 1] || "";
          if (title) {
            addNote(type, title, date, author);
          }
        } else if (dateIdx === 1 && cells[0]) {
          // Alternative layout: [0] Note Title, [1] Created On, [2] Created By
          addNote("General note", cells[0], cells[1], cells[2] || "");
        }
      });
    });

    // 2. Direct XML regex fallback if DOM rows produced nothing
    if (notesList.length === 0) {
      const tvMatches = Array.from(decodedXml.matchAll(/<span[^>]+ct="TV"[^>]*>([^<]+)<\/span>/gi))
        .map((m) => cleanSapCellText(m[1]).trim())
        .filter(Boolean);
      const noise = new Set(["status", "note type", "valid from", "valid until", "start date", "end date", "active hold", "empty", "content of list", "to select all, press the spacebar", "to select a row, press the spacebar."]);
      const cleaned = tvMatches.filter((v) => !noise.has(v.toLowerCase()));
      const isShortLevelToken = (s) =>
        /^(?:[ABC][0-2](?:\.[12])?|PP[1-6]|LP[1-3]|UP[1-6]|L?SA[12]|L?SB[12]|USA[12]|USB[12]|USC1|P?ST[AB]|EY[1-3]|BEG[A-E]|IELTS|DUCKS|OWLS|CAMELS|EAGLES|WHALES)$/i.test(s || "");

      for (let i = 0; i < cleaned.length; i++) {
        const v = cleaned[i];
        const nextIsDate = cleaned[i + 1] && /\d{2}\.\d{2}\.\d{4}/.test(cleaned[i + 1]);
        if (nextIsDate && (isShortLevelToken(v) || !/^[A-Z0-9_]{3,15}$/.test(v))) {
          const type = i > 0 && /^(?:General note|Academic|OLC|Data Migration|Registration|Attendance(?:\/Assessment)?|Finance|School)$/i.test(cleaned[i - 1]) ? cleaned[i - 1] : "General note";
          const title = v;
          const date = cleaned[i + 1];
          const author = cleaned[i + 2] && /^[A-Za-z0-9_]{3,16}$/.test(cleaned[i + 2]) ? cleaned[i + 2] : "";
          addNote(type, title, date, author);
        }
      }
    }

    // Direct XML detection for No Level note (as logged by British Council advisors)
    const noLevelMatch = decodedXml.match(/\b(No\s*Level)\b/i);
    if (noLevelMatch && !notesList.some((n) => /no\s*level/i.test(n.title))) {
      const nearChunk = decodedXml.slice(Math.max(0, noLevelMatch.index - 120), Math.min(decodedXml.length, noLevelMatch.index + 200));
      const dateM = nearChunk.match(/(\d{2}\.\d{2}\.\d{4})/);
      const userM = nearChunk.match(/\b([A-Z0-9_]{4,15})\b/);
      const author = userM && userM[1] !== "HTML" && userM[1] !== "SPAN" && userM[1] !== "NONE" ? userM[1] : "Advisor";
      const nlDate = dateM ? dateM[1] : "";
      notesList.unshift({
        type: "Placement Test Result",
        title: "No Level",
        createdOn: nlDate,
        createdBy: author,
        text: "Student did not achieve passing score on placement test assessment.",
        detectedLevel: "No Level (Failed PT)",
        isNoLevel: true,
        dateNum: parseSapDateToNum(nlDate),
      });
      rawNotesList.unshift(["No Level", nlDate, author].filter(Boolean).join(" • "));
    }

    // 3. Textarea or multi-line note content inside the current Notes response
    const textareas = Array.from(tempContainer.querySelectorAll("textarea, [ct='TE']"));
    textareas.forEach((ta) => {
      const val = cleanSapCellText(ta.value || ta.textContent || "").trim();
      if (val && !rawNotesList.includes(val)) {
        rawNotesList.push(val);
        if (!notesList.some((n) => n.title === val || n.text === val)) {
          const det = detectLevelFromNotesText(val);
          notesList.push({
            type: "Note Detail",
            title: val,
            text: val,
            detectedLevel: det.detectedLevel,
            isNoLevel: det.isNoLevel,
            dateNum: 0,
          });
        }
      }
    });

    // 4. Level detection from notes (sorted chronologically newest first by Created On date;
    //    prefer specific levels over generic "Beginner (A0)" on the same date)
    const isGenericA0Lvl = (lvl) => !lvl || /^Beginner\s*\(A0\)$|^A0$/i.test(lvl);
    const notesWithLevel = notesList
      .filter((n) => n.detectedLevel)
      .sort((a, b) => {
        const dDiff = (b.dateNum || 0) - (a.dateNum || 0);
        if (dDiff !== 0) return dDiff;
        const aGen = isGenericA0Lvl(a.detectedLevel) ? 1 : 0;
        const bGen = isGenericA0Lvl(b.detectedLevel) ? 1 : 0;
        return aGen - bGen;
      });

    if (notesWithLevel.length > 0) {
      const newest = notesWithLevel[0];
      return {
        notesList,
        rawNotesList,
        detectedLevel: newest.detectedLevel,
        isNoLevel: newest.isNoLevel,
        detectedLevelDate: newest.createdOn || "",
        detectedLevelDateNum: newest.dateNum || 0,
      };
    }

    const notesOnlyText = notesList.map((n) => `${n.text || ""} ${n.title || ""}`).join(" ");
    const lvl = detectLevelFromNotesText(notesOnlyText);
    return {
      notesList,
      rawNotesList,
      detectedLevel: lvl.detectedLevel,
      isNoLevel: lvl.isNoLevel,
      detectedLevelDate: "",
      detectedLevelDateNum: 0,
    };
  }

  function parseSapDateToNum(dateStr) {
    if (!dateStr) return 0;
    const s = String(dateStr).trim();
    const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (dmy) {
      return parseInt(dmy[3], 10) * 10000 + parseInt(dmy[2], 10) * 100 + parseInt(dmy[1], 10);
    }
    const ymd = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (ymd) {
      return parseInt(ymd[1], 10) * 10000 + parseInt(ymd[2], 10) * 100 + parseInt(ymd[3], 10);
    }
    const dt = new Date(s);
    if (!isNaN(dt.getTime())) {
      return dt.getFullYear() * 10000 + (dt.getMonth() + 1) * 100 + dt.getDate();
    }
    return 0;
  }

  /**
   * Comprehensive British Council Egypt Note-Level Detector:
   * Accurately extracts Young Learner (EY, Starters, Primary Plus / LP / UP, Lower & Upper Secondary Plus),
   * Adult Beginner (Beg A–E), Adult General English (BCE / MyClass A1–C2, Elementary..Advanced, IELTS),
   * and No Level (Failed PT), including progression phrases like "Completed Beg A -> move to Beg B"
   * or standalone shorthand notes like "A2", "B1", "PP3", "UP 2", "LP +1", "Sec A2", "Beg B".
   */
  const NOTE_LEVEL_RULES = [
    // 1. Failed PT / No Level (must not match SAP's empty "No level assigned" placeholder)
    { re: /\b(?:no[\s\-_]*level(?!\s*assigned)|not\s*placed|unplaced|failed\s*pt|did\s*not\s*pass|below\s*(?:beg(?:inner)?\s*a|a0))\b|(?:ساقط|راسب|لم\s*يجتز)/gi, resolve: () => ({ detectedLevel: "No Level (Failed PT)", isNoLevel: true }) },

    // 2. Early Years (Ages 4–5)
    { re: /\b(?:ey[\s\-_]*3|early[\s\-_]*years[\s\-_]*3|owls)\b/gi, resolve: () => ({ detectedLevel: "Early Years 3", isNoLevel: false }) },
    { re: /\b(?:ey[\s\-_]*2|early[\s\-_]*years[\s\-_]*2|ducks)\b/gi, resolve: () => ({ detectedLevel: "Early Years 2", isNoLevel: false }) },
    { re: /\b(?:ey[\s\-_]*1|early[\s\-_]*years[\s\-_]*1|pre[\s\-_]*school)\b/gi, resolve: () => ({ detectedLevel: "Early Years 1", isNoLevel: false }) },

    // 3. Starters A & B (Ages 6–11)
    { re: /\b(?:up[\s\-_]*starter(?:s)?[\s\-_]*b?|lp[\s\-_]*starter(?:s)?[\s\-_]*b|primary[\s\-_]*starter(?:s)?[\s\-_]*b|starter(?:s)?[\s\-_]*b|up[\s\-_]*stb|lp[\s\-_]*stb|pstb|st[\s\-_]*b)\b/gi, resolve: () => ({ detectedLevel: "Starter B", isNoLevel: false }) },
    { re: /\b(?:lp[\s\-_]*starter(?:s)?[\s\-_]*a?|primary[\s\-_]*starter(?:s)?[\s\-_]*a|starter(?:s)?[\s\-_]*a|lp[\s\-_]*sta|psta|st[\s\-_]*a)\b/gi, resolve: () => ({ detectedLevel: "Starter A", isNoLevel: false }) },

    // 4. Primary Plus 1–6 (including LP 1..3, LP +1..3, UP 1..6, UP +1..6, Primary +1..6, PP1..6, P+1..6 & Summer animals)
    { re: /\b(?:(?:lp|up)[\s\-_]*)?(?:primary[\s\-_]*plus|pri[\s\-_]*plus|pplus|primary|pp|p)[\s\-_+]*([1-6])\b/gi, resolve: (m) => ({ detectedLevel: `Primary Plus ${m[1]}`, isNoLevel: false }) },
    { re: /\b(?:lprimary|lower[\s\-_]*primary|lp)[\s\-_+]*([1-3])\b/gi, resolve: (m) => ({ detectedLevel: `Primary Plus ${m[1]}`, isNoLevel: false }) },
    { re: /\b(?:uprimary|upper[\s\-_]*primary|up)[\s\-_+]*([1-6])\b/gi, resolve: (m) => ({ detectedLevel: `Primary Plus ${m[1]}`, isNoLevel: false }) },
    { re: /\bwhales\b/gi, resolve: () => ({ detectedLevel: "Primary Plus 6", isNoLevel: false }) },
    { re: /\beagles\b/gi, resolve: () => ({ detectedLevel: "Primary Plus 4", isNoLevel: false }) },
    { re: /\bcrocodiles\b/gi, resolve: () => ({ detectedLevel: "Primary Plus 2", isNoLevel: false }) },
    { re: /\bcamels\b/gi, resolve: () => ({ detectedLevel: "Primary Plus 1", isNoLevel: false }) },

    // 5. Upper Secondary Plus (Ages 15–17)
    { re: /\b(?:upper[\s\-_]*secondary(?:[\s\-_]*plus)?[\s\-_]*c1(?:\.1)?|u[\s\-_]*secondary[\s\-_]*c1(?:\.1)?|usec(?:[\s\-_]*plus)?[\s\-_]*c1(?:\.1)?|us[\s\-_]*c1(?:\.1)?|usc1(?:\.1)?|sc1(?:\.1)?|c1\.1)\b/gi, resolve: () => ({ detectedLevel: "Upper Secondary Plus C1.1", isNoLevel: false }) },
    { re: /\b(?:upper[\s\-_]*secondary(?:[\s\-_]*plus)?[\s\-_]*b2(?:\.1)?|u[\s\-_]*secondary[\s\-_]*b2(?:\.1)?|usec(?:[\s\-_]*plus)?[\s\-_]*b2(?:\.1)?|us[\s\-_]*b2(?:\.1)?|usb2(?:\.1)?|b2\.1)\b/gi, resolve: () => ({ detectedLevel: "Upper Secondary Plus B2.1", isNoLevel: false }) },
    { re: /\b(?:upper[\s\-_]*secondary(?:[\s\-_]*plus)?[\s\-_]*b1(?:\.1)?|u[\s\-_]*secondary[\s\-_]*b1(?:\.1)?|usec(?:[\s\-_]*plus)?[\s\-_]*b1(?:\.1)?|us[\s\-_]*b1(?:\.1)?|usb1(?:\.1)?|b1\.1|us[\s\-_]*int(?:ermediate)?(?:\+)?)\b/gi, resolve: () => ({ detectedLevel: "Upper Secondary Plus B1.1", isNoLevel: false }) },
    { re: /\b(?:upper[\s\-_]*secondary(?:[\s\-_]*plus)?[\s\-_]*a2|u[\s\-_]*secondary[\s\-_]*a2|usec(?:[\s\-_]*plus)?[\s\-_]*a2|us[\s\-_]*a2|usa2|us[\s\-_]*pre[\s\-_]*int(?:ermediate)?(?:\+)?|usec[\s\-_]*pi)\b/gi, resolve: () => ({ detectedLevel: "Upper Secondary Plus A2", isNoLevel: false }) },
    { re: /\b(?:upper[\s\-_]*secondary(?:[\s\-_]*plus)?[\s\-_]*a1|u[\s\-_]*secondary[\s\-_]*a1|usec(?:[\s\-_]*plus)?[\s\-_]*a1|us[\s\-_]*a1|usa1|us[\s\-_]*elem(?:entary)?)\b/gi, resolve: () => ({ detectedLevel: "Upper Secondary Plus A1", isNoLevel: false }) },

    // 6. Lower Secondary Plus (Ages 12–14)
    { re: /\b(?:(?:lower[\s\-_]*)?secondary(?:[\s\-_]*plus)?[\s\-_]*b2(?:\.2)?|l[\s\-_]*secondary[\s\-_]*b2(?:\.2)?|l?sec(?:[\s\-_]*plus)?[\s\-_]*b2(?:\.2)?|l?sb2(?:\.2)?|b2\.2)\b/gi, resolve: () => ({ detectedLevel: "Secondary Plus B2.2", isNoLevel: false }) },
    { re: /\b(?:(?:lower[\s\-_]*)?secondary(?:[\s\-_]*plus)?[\s\-_]*b1(?:\.2)?|l[\s\-_]*secondary[\s\-_]*b1(?:\.2)?|l?sec(?:[\s\-_]*plus)?[\s\-_]*b1(?:\.2)?|l?sb1(?:\.2)?|b1\.2|sec(?:ondary)?[\s\-_]*int(?:ermediate)?(?:\+)?)\b/gi, resolve: () => ({ detectedLevel: "Secondary Plus B1.2", isNoLevel: false }) },
    { re: /\b(?:(?:lower[\s\-_]*)?secondary(?:[\s\-_]*plus)?[\s\-_]*a2|l[\s\-_]*secondary[\s\-_]*a2|l?sec(?:[\s\-_]*plus)?[\s\-_]*a2|l?sa2|sec(?:ondary)?[\s\-_]*pre[\s\-_]*int(?:ermediate)?(?:\+)?|sec[\s\-_]*pi)\b/gi, resolve: () => ({ detectedLevel: "Secondary Plus A2", isNoLevel: false }) },
    { re: /\b(?:(?:lower[\s\-_]*)?secondary(?:[\s\-_]*plus)?[\s\-_]*a1|l[\s\-_]*secondary[\s\-_]*a1|l?sec(?:[\s\-_]*plus)?[\s\-_]*a1|l?sa1|sec(?:ondary)?[\s\-_]*elem(?:entary)?)\b/gi, resolve: () => ({ detectedLevel: "Secondary Plus A1", isNoLevel: false }) },

    // 7. Adult Beginner A–E
    { re: /\b(?:ad[\s\-_]*)?(?:beg(?:inner)?|level)[\s\-_:]*([A-E])\b/gi, resolve: (m) => ({ detectedLevel: `Beginner ${m[1].toUpperCase()}`, isNoLevel: false }) },

    // 8. IELTS
    { re: /\bielts(?:\s*(?:teens|coach|prep))?\b/gi, resolve: (m) => ({ detectedLevel: /teens/i.test(m[0]) ? "IELTS Teens" : "IELTS", isNoLevel: false }) },

    // 9. Adult General English / CEFR (BCE / MyClass / standalone A1, A2, B1, B2, C1, C2 & named English levels)
    { re: /\b(?:bce|myclass|adult)?[\s\-_:]*([ABC][12])(?:\+|\b)/gi, resolve: (m) => ({ detectedLevel: m[1].toUpperCase(), isNoLevel: false }) },
    { re: /\bupper[\s\-_]*int(?:ermediate)?\b/gi, resolve: () => ({ detectedLevel: "B2", isNoLevel: false }) },
    { re: /\bpre[\s\-_]*int(?:ermediate)?\b/gi, resolve: () => ({ detectedLevel: "A2", isNoLevel: false }) },
    { re: /\bintermediate\b/gi, resolve: () => ({ detectedLevel: "B1", isNoLevel: false }) },
    { re: /\belementary\b/gi, resolve: () => ({ detectedLevel: "A1", isNoLevel: false }) },
    { re: /\badvanced\b/gi, resolve: () => ({ detectedLevel: "C1", isNoLevel: false }) },

    // 10. Generic A0 (lowest specificity — only if no specific Beg A–E or CEFR level matched)
    { re: /\bA0\b/gi, resolve: () => ({ detectedLevel: "Beginner (A0)", isNoLevel: false }) },
  ];

  function collectLevelHitsInSegment(seg) {
    const s = String(seg || "");
    if (!s.trim()) return [];
    const hits = [];
    for (let rIdx = 0; rIdx < NOTE_LEVEL_RULES.length; rIdx++) {
      const rule = NOTE_LEVEL_RULES[rIdx];
      const rx = new RegExp(rule.re.source, "gi");
      let m;
      while ((m = rx.exec(s)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        // Skip if an earlier higher-specificity rule already matched overlapping characters (e.g. "Secondary Plus A1" vs "A1")
        const overlapsHigherRule = hits.some((h) => h.ruleIdx < rIdx && start < h.end && end > h.start);
        if (overlapsHigherRule) continue;
        const resolved = rule.resolve(m);
        if (resolved && resolved.detectedLevel) {
          hits.push({
            start,
            end,
            ruleIdx: rIdx,
            isGenericA0: /^Beginner\s*\(A0\)$/i.test(resolved.detectedLevel),
            ...resolved,
          });
        }
      }
    }
    hits.sort((a, b) => a.start - b.start || a.ruleIdx - b.ruleIdx);
    return hits;
  }

  function detectLevelFromNotesText(text, extraXml) {
    const t = String(text || "").trim();
    if (!t) {
      if (extraXml && /\bNo\s*Level\b/i.test(String(extraXml)) && !/no\s*level\s*assigned/i.test(String(extraXml))) {
        return { detectedLevel: "No Level (Failed PT)", isNoLevel: true };
      }
      return { detectedLevel: null, isNoLevel: false };
    }

    // 1. Check explicit target/outcome directives first (e.g. "Completed Beg A -> move to Beg B", "Placed in: A2", "Recommended level: PP3")
    const targetPhraseRe = /(?:move\s*(?:to|into)|upgrade\s*(?:to)?|progress\s*(?:to)?|next(?:\s*level)?|book(?:ing)?|placed?\s*(?:in|at|into)?|recommended(?:\s*level)?|final(?:\s*level)?|target(?:\s*level)?|pt\s*result|result|->|→|=>)\s*[:=\-]?\s*([^\r\n.;,]{1,45})/gi;
    let tm;
    let lastTargetHit = null;
    while ((tm = targetPhraseRe.exec(t)) !== null) {
      const subHits = collectLevelHitsInSegment(tm[1]).filter((h) => !h.isGenericA0);
      if (subHits.length > 0) {
        lastTargetHit = subHits[subHits.length - 1];
      }
    }
    if (lastTargetHit) {
      return { detectedLevel: lastTargetHit.detectedLevel, isNoLevel: lastTargetHit.isNoLevel };
    }

    // 2. Scan full text; prefer specific levels over generic A0, and if multiple levels appear in chronological flow, pick the last one
    //    (unless followed by "(previously X)" / "(was X)")
    const cleanedForFlow = t.replace(/\(\s*(?:was|previously|old|from)\s+[^)]+\)/gi, " ");
    const allHits = collectLevelHitsInSegment(cleanedForFlow);
    const specificHits = allHits.filter((h) => !h.isGenericA0);
    if (specificHits.length > 0) {
      const chosen = specificHits[specificHits.length - 1];
      return { detectedLevel: chosen.detectedLevel, isNoLevel: chosen.isNoLevel };
    }
    if (allHits.length > 0) {
      return { detectedLevel: allHits[allHits.length - 1].detectedLevel, isNoLevel: allHits[allHits.length - 1].isNoLevel };
    }
    return { detectedLevel: null, isNoLevel: false };
  }

  function parseBookingHistoryScreen(vdom, rawXml, existingBookings = []) {
    const bookings = Array.isArray(existingBookings) ? [...existingBookings] : [];
    const seenRowKeys = new Set(
      bookings.map(
        (b) =>
          `${b.courseCode}|${b.classTitle}|${b.className}|${b.session}|${b.status}|${b.bookingDate}|${b.bookingTime}`
      )
    );

    const unescaped = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const decodedXml = decodeHtmlEntities(unescaped);

    const backBtnM =
      decodedXml.match(/id="(WD[0-9A-F]+)"[^>]*ct="B"[^>]*lsdata='\{[^']*?"0"\s*:\s*"Back"/i) ||
      decodedXml.match(/ct="B"[^>]*id="(WD[0-9A-F]+)"[^>]*lsdata='\{[^']*?"0"\s*:\s*"Back"/i);
    const backFromHistoryBtn = backBtnM ? backBtnM[1] : null;

    // 1. Semantic ATS extraction using SAP WebAssistant data-hints (FPM_LIST_UIBB_ATS)
    // SapTableCS (ct="STCS") splits frozen left columns (e.g. Course link <a ct="LN"> in -mrss-cont-left-Row-<index>)
    // from scrollable columns (-mrss-cont-none-Row-<index>). Map frozen left row links first!
    const leftLinkByRowIndex = {};
    const leftRowRe = /<tr[^>]*\bid="[A-Za-z0-9_\-]+-mrss-cont-left-Row-(\d+)"[^>]*>([\s\S]*?)<\/tr>/gi;
    let lrm;
    while ((lrm = leftRowRe.exec(decodedXml)) !== null) {
      const rIdx = parseInt(lrm[1], 10);
      const lHtml = lrm[2] || "";
      const lMatch =
        lHtml.match(/<a[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="LN"[^>]*>/i) ||
        lHtml.match(/<a[^>]*\bct="LN"[^>]*\bid="(WD[0-9A-F]+)"[^>]*>/i) ||
        lHtml.match(/<a[^>]*\bid="(WD[0-9A-F]+)"[^>]*>/i);
      if (lMatch && lMatch[1] && !leftLinkByRowIndex[rIdx]) {
        leftLinkByRowIndex[rIdx] = lMatch[1];
      }
    }

    const rowIdRegex = /id="[A-Za-z0-9_\-]+-mrss-cont-none-Row-(\d+)"/g;
    const rowPositions = [];
    let rm;
    while ((rm = rowIdRegex.exec(decodedXml)) !== null) {
      rowPositions.push({ rowIndex: parseInt(rm[1], 10), index: rm.index });
    }

    if (rowPositions.length > 0) {
      for (let i = 0; i < rowPositions.length; i++) {
        const start = rowPositions[i].index;
        const tbodyEnd = decodedXml.indexOf("</tbody>", start);
        const end =
          i + 1 < rowPositions.length
            ? rowPositions[i + 1].index
            : tbodyEnd > start
            ? tbodyEnd
            : start + 45000;
        const chunk = decodedXml.slice(start, end > start ? end : start + 45000);

        function getHint(field) {
          const stripPseudo = (html) =>
            String(html || "").replace(/<span\b[^>]*pseudoHidden[^>]*>[\s\S]*?<\/span>/gi, "");
          const reStrict = new RegExp('LIST_VIEW\\.' + field + '(?:\\.[0-9]+)?["}][^>]*>([\\s\\S]*?)<\\/(?:span|td|div|a)', 'i');
          const reFallback = new RegExp('LIST_VIEW\\.' + field + '[^"]*"[^>]*>([\\s\\S]*?)<\\/(?:span|td|div|a)', 'i');
          const m = chunk.match(reStrict) || chunk.match(reFallback);
          if (m && m[1]) {
            const cleaned = cleanSapCellText(stripPseudo(m[1]).replace(/<[^>]+>/g, ""));
            if (cleaned) return cleaned;
          }
          const inpRe = new RegExp('<input[^>]*LIST_VIEW\\.' + field + '[^>]*value="([^"]*)"', 'i');
          const im = chunk.match(inpRe);
          if (im && im[1]) return cleanSapCellText(im[1]);
          return "";
        }

        const linkM =
          chunk.match(/<a[^>]*\bid="(WD[0-9A-F]+)"[^>]*\bct="LN"[^>]*>/i) ||
          chunk.match(/<a[^>]*\bct="LN"[^>]*\bid="(WD[0-9A-F]+)"[^>]*>/i) ||
          chunk.match(/<a[^>]*\bid="(WD[0-9A-F]+)"[^>]*>/i);
        const linkId = (linkM && linkM[1]) || leftLinkByRowIndex[rowPositions[i].rowIndex] || "";
        const courseCode = getHint("E_SHORT_FPM_CE") || getHint("SM_SHORT_FPM_CE");
        const courseDescription = getHint("SM_STEXT_FPM_CE");
        const classTitle = getHint("E_SHORT_FPM_CE") || courseCode;
        const className = getHint("E_STEXT_FPM_CE");
        const teacherName = getHint("TEACHER_FPM_CE");
        const teachingCentre = getHint("O_STEXT_FPM_CE");
        const periodStart = getHint("PERID_BEGDA_FPM_CE");
        const periodEnd = getHint("PERID_ENDDA_FPM_CE");
        const classStart = getHint("EV_BEGDA_FPM_CE") || getHint("E_BEGDA_FPM_CE") || getHint("BEGDA_FPM_CE");
        const classEnd = getHint("EV_ENDDA_FPM_CE") || getHint("E_ENDDA_FPM_CE") || getHint("ENDDA_FPM_CE");
        const sessionParts = [getHint("PERYR_FPM_CE"), getHint("PERIT_FPM_CE"), periodStart, periodEnd].filter(Boolean);
        const session = sessionParts.join(" ");
        const bookingSource = getHint("ORIGIN_FPM_CE");
        const bookingType = getHint("BOOKING_TYPE_FPM_CE");
        const status = getHint("SMSTATUST_FPM_CE");
        const bookingDate = getHint("BOOKDATE_FPM_CE") || getHint("CREATED_ON_FPM_CE") || getHint("CRDAT_FPM_CE");
        const bookingTime = getHint("BOOKTIME_FPM_CE") || getHint("CREATED_AT_FPM_CE");

        if (courseCode || courseDescription || className) {
          // Key MUST include className and status so prebooked options at the exact same minute are preserved
          const key = `${courseCode}|${classTitle}|${className}|${session}|${status}|${bookingDate}|${bookingTime}`;
          if (!seenRowKeys.has(key)) {
            seenRowKeys.add(key);
            bookings.push({
              courseCode,
              courseDescription,
              classTitle,
              className,
              teacherName,
              teachingCentre,
              session,
              bookingSource,
              bookingType,
              status,
              bookingDate,
              bookingTime,
              actualStartDate: classStart || "",
              actualEndDate: classEnd || "",
              linkId,
            });
          }
        }
      }
    }

    // 2. DOM-based extraction (for live VDOM or standard non-ATS tables)
    if (bookings.length === 0) {
      const tempContainer = document.createElement("div");
      applySapDeltaUpdates(rawXml, tempContainer);
      const searchRoots = [tempContainer, vdom].filter(Boolean);

      searchRoots.forEach((root) => {
        const hdrTables = Array.from(root.querySelectorAll('table[id$="-mrss-hdr-none-content"], table'));

        hdrTables.forEach((hdrTbl) => {
          const ths = Array.from(hdrTbl.querySelectorAll("th, [role='columnheader']")).map((th) =>
            cleanSapCellText(th.textContent || "")
          );
          if (ths.length === 0) return;

          const isCourseTable = ths.some((h) => /Course|Teaching centre|Bkg\.\s*Status|Booking Date/i.test(h));
          if (!isCourseTable) return;

          const hdrId = hdrTbl.getAttribute("id") || "";
          let contTbl = hdrTbl;
          if (hdrId.endsWith("-mrss-hdr-none-content")) {
            const baseId = hdrId.replace(/-mrss-hdr-none-content$/, "");
            const foundCont = root.querySelector(`[id="${CSS.escape(baseId + "-mrss-cont-none-content")}"]`);
            if (foundCont) contTbl = foundCont;
          }

          // Select outer table rows only (avoid nested tables)
          const rows = Array.from(contTbl.querySelectorAll('tr[id*="-mrss-cont-none-Row-"]'));
          const targetRows = rows.length > 0 ? rows : Array.from(contTbl.querySelectorAll('tbody > tr')).filter((r) => !r.querySelector("th"));

          targetRows.forEach((tr) => {
            const stcTds = Array.from(tr.querySelectorAll('td[subct="STC"]'));
            const allTds = stcTds.length >= 5 ? stcTds : Array.from(tr.children).filter((el) => el.tagName === "TD");
            if (allTds.length < 5) return;

            const tds = allTds.map((td) => cleanSapCellText(td.textContent || ""));
            const nonEmpty = tds.filter(Boolean);
            if (nonEmpty.length < 3) return;

            const courseCode = tds[0] || "";
            const courseDescription = tds[1] || "";
            const classTitle = tds[2] || "";
            const className = tds[3] || "";
            const teacherName = tds[4] || "";
            const teachingCentre = tds[5] || "";
            const session = tds[6] || "";
            const bookingSource = tds[7] || "";
            const bookingType = tds[8] || "";
            const status = tds[9] || "";
            const bookingDate = tds[10] || "";
            const bookingTime = tds[11] || "";
            let linkEl = tr.querySelector('a[id^="WD"][ct="LN"], a[id^="WD"]');
            if (!linkEl) {
              const trIdAttr = tr.getAttribute("id") || "";
              const leftRowId = trIdAttr.replace(/-mrss-cont-none-Row-(\d+)$/i, "-mrss-cont-left-Row-$1");
              if (leftRowId && leftRowId !== trIdAttr) {
                const leftTr = root.querySelector(`[id="${CSS.escape(leftRowId)}"]`);
                if (leftTr) linkEl = leftTr.querySelector('a[id^="WD"][ct="LN"], a[id^="WD"]');
              }
            }
            const linkId = (linkEl && linkEl.getAttribute("id")) || "";

            if (!courseCode && !courseDescription && !session) return;
            const key = `${courseCode}|${classTitle}|${className}|${session}|${status}|${bookingDate}|${bookingTime}`;
            if (!seenRowKeys.has(key)) {
              seenRowKeys.add(key);
              bookings.push({
                courseCode,
                courseDescription,
                classTitle,
                className,
                teacherName,
                teachingCentre,
                session,
                bookingSource,
                bookingType,
                status,
                bookingDate,
                bookingTime,
                linkId,
              });
            }
          });
        });
      });
    }

    return { bookings, backFromHistoryBtn };
  }

  function parseRecommendedAcademicLevel(vdom, rawXml) {
    const unescapedXml = String(rawXml || "")
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const decodedXml = decodeHtmlEntities(unescapedXml);

    const recLevels = [];
    const container = document.createElement("div");
    container.innerHTML = decodedXml;

    const searchRoots = [container, vdom].filter(Boolean);

    // 1. Precise row-by-row parsing from table rows (TR elements)
    const lvlRegex = /^(?:[A-C][1-2](?:\.[1-2])?|Beginner(?:\s+[A-E]|\s*\(A0\))?|Primary\s+Plus\s+\d|Primary\s+Starter\s+[AB]|Secondary\s+Plus\s+[A-C]\d?|Pre-School\s+\d|IELTS[\w\s-]*)$/i;
    searchRoots.forEach((root) => {
      if (recLevels.length > 0) return;
      const rows = Array.from(root.querySelectorAll("tr"));
      rows.forEach((tr) => {
        const cellEls = Array.from(tr.querySelectorAll('td[subct="STC"], td'));
        if (cellEls.length < 3) return;
        const cells = cellEls.map((td) => {
          const inp = td.querySelector("input, textarea");
          if (inp) {
            const iv = cleanSapCellText(inp.value || inp.getAttribute("value") || "").trim();
            if (iv) return iv;
          }
          return cleanSapCellText(td.textContent || "").trim();
        });

        const lvlIdx = cells.findIndex((c) => lvlRegex.test(c));
        if (lvlIdx >= 0) {
          const level = cells[lvlIdx];
          const dates = cells.filter((c) => /^\d{2}\.\d{2}\.\d{4}/.test(c));
          const origin = cells.find((c) => /^(?:Placement\s*test|Manually|Webshop|Front\s*office|Back\s*office)$/i.test(c)) || "";
          const reference = cells.find((c) => /Consultation|Course|Level|Test/i.test(c)) || "";
          const changedBy = cells.find((c) => /^[A-Z0-9_]{3,15}$/.test(c) && !/^(?:HTML|SPAN|DIV|NONE)$/i.test(c) && c !== level) || "";
          const isSelected = Boolean(tr.querySelector('input[type="radio"]:checked, [aria-checked="true"], [role="radio"][aria-checked="true"]'));

          recLevels.push({
            level,
            origin,
            reference,
            note: "",
            timestamp: dates[0] || "",
            validUntil: dates[1] || "",
            changedBy,
            changedOn: dates[2] || dates[0] || "",
            selected: isSelected,
          });
        }
      });
    });

    // 2. Fallback to flat cells if table rows were not found
    if (recLevels.length === 0) {
      let cells = [];
      searchRoots.forEach((root) => {
        if (cells.length > 0) return;
        const stcTds = Array.from(root.querySelectorAll('td[subct="STC"]'));
        if (stcTds.length > 0) {
          cells = stcTds.map((td) => cleanSapCellText(td.textContent || ""));
        }
      });

      if (cells.length === 0) {
        const stcMatches = Array.from(decodedXml.matchAll(/subct="STC"[^>]*>([\s\S]*?)<\/td>/gi));
        cells = stcMatches.map((m) => cleanSapCellText(m[1]));
      }

      let currentRow = null;
      cells.forEach((c) => {
        if (!c) return;
        const isLevel = lvlRegex.test(c);
        if (isLevel) {
          if (currentRow && currentRow.level) {
            recLevels.push(currentRow);
          }
          currentRow = {
            level: c,
            origin: "",
            reference: "",
            note: "",
            timestamp: "",
            validUntil: "",
            changedBy: "",
            changedOn: "",
          };
        } else if (currentRow) {
          if (/^\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2}:\d{2})?$/.test(c)) {
            if (!currentRow.timestamp) currentRow.timestamp = c;
            else if (!currentRow.validUntil) currentRow.validUntil = c;
            else if (!currentRow.changedOn) currentRow.changedOn = c;
          } else if (/^(?:Placement\s*test|Manually|Webshop|Front\s*office|Back\s*office)$/i.test(c)) {
            currentRow.origin = c;
          } else if (/Consultation|Course|Level|Test/i.test(c)) {
            currentRow.reference = c;
          } else if (/^[A-Z0-9_]{3,15}$/.test(c) && !/^(?:HTML|SPAN|DIV|NONE)$/i.test(c)) {
            currentRow.changedBy = c;
          } else if (c.length > 2 && !currentRow.note) {
            currentRow.note = c;
          }
        }
      });
      if (currentRow && currentRow.level) {
        recLevels.push(currentRow);
      }
    }

    // Annotate each recLevel with dateNum and sort chronologically to find the newest entry
    recLevels.forEach((r) => {
      const dStr = r.changedOn || (r.timestamp ? r.timestamp.split(" ")[0] : "");
      r.dateStr = dStr;
      r.dateNum = parseSapDateToNum(dStr);
    });
    const sortedByDate = [...recLevels].sort((a, b) => (b.dateNum || 0) - (a.dateNum || 0));
    const selectedRec = recLevels.find((r) => r.selected);
    const latestRec = (sortedByDate.length > 0 && sortedByDate[0].dateNum > 0)
      ? sortedByDate[0]
      : (selectedRec || (recLevels.length > 0 ? recLevels[recLevels.length - 1] : null));
    const latestRecLevel = latestRec ? latestRec.level : null;
    const latestRecDate = latestRec ? (latestRec.dateStr || "") : "";
    const latestRecDateNum = latestRec ? (latestRec.dateNum || 0) : 0;

    return {
      recLevels,
      latestRec,
      latestRecLevel,
      latestRecDate,
      latestRecDateNum,
    };
  }

  function parseSapNumber(raw) {
    if (raw === null || raw === undefined) return 0;
    let s = String(raw).replace(/[\u00a0\s]/g, "").trim();
    if (!s || /^empty$/i.test(s)) return 0;

    let isNeg = false;
    if (s.startsWith("(") && s.endsWith(")")) {
      isNeg = true;
      s = s.slice(1, -1).trim();
    }
    if (s.endsWith("-")) {
      isNeg = true;
      s = s.slice(0, -1).trim();
    } else if (s.startsWith("-")) {
      isNeg = true;
      s = s.slice(1).trim();
    } else if (s.startsWith("+")) {
      s = s.slice(1).trim();
    }

    if (/,\d{1,2}$/.test(s)) {
      // SAP European decimal notation: e.g. "24.400,00" or "200,00"
      s = s.replace(/\./g, "").replace(/,/g, ".");
    } else if (/\.\d{1,2}$/.test(s)) {
      // SAP English/US decimal notation: e.g. "24,400.00" or "200.00"
      s = s.replace(/,/g, "");
    } else {
      s = s.replace(/,/g, "");
    }

    const num = parseFloat(s);
    if (!Number.isFinite(num)) return 0;
    const rounded = Math.round(num * 100) / 100;
    return isNeg && rounded !== 0 ? -rounded : rounded;
  }

  function mapPaymentDocType(dt) {
    const code = String(dt || "").trim().toUpperCase();
    if (code === "CP") return "Card / POS (CP)";
    if (code === "CS") return "Cash (CS)";
    if (code === "BT" || code === "BK" || code === "TR") return `Bank Transfer (${code})`;
    if (code === "CH" || code === "CK") return `Cheque (${code})`;
    if (code === "ON" || code === "WB" || code === "EP") return `Online (${code})`;
    return code ? `Payment (${code})` : "Payment";
  }

  function formatMoneyAmount(val, currency = "EGP", showPlus = false) {
    const abs = Math.abs(Number(val) || 0);
    const hasCents = Math.abs(abs - Math.round(abs)) >= 0.01;
    const numStr = abs.toLocaleString("en-US", {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: hasCents ? 2 : 0,
    });
    const prefix = val < 0 ? "-" : val > 0 && showPlus ? "+" : "";
    return `${prefix}${numStr} ${currency}`;
  }

  function parseAccountBalance(htmlOrXml) {
    const emptyResult = {
      open: 0,
      debit: 0,
      credit: 0,
      totalPaidNet: 0,
      currency: "EGP",
      isCredit: false,
      isDebt: false,
      isSettled: true,
      noPostingsYet: false,
      hasTotalRow: false,
      hasMoreRows: false,
      amount: 0,
      formatted: "0 EGP",
      payments: [],
      openItems: [],
      lineItems: [],
      fetchedFromSap: false,
    };

    if (!htmlOrXml) return emptyResult;

    const unescaped = String(htmlOrXml)
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const decoded = decodeHtmlEntities(unescaped);

    // Case 1: SAP FPL9 Selection Screen returned "No items selected" (brand-new student with zero postings)
    const hasAbapCells = /wnd\[0\]\/usr\/lbl\[\d+,\d+\]/i.test(decoded);
    if (!hasAbapCells && /No\s+items\s+selected/i.test(decoded)) {
      return {
        ...emptyResult,
        noPostingsYet: true,
        hasTotalRow: true,
        fetchedFromSap: true,
      };
    }

    // Extract ABAP List cells by exact (col, row) coordinates from SAP ITS WebGUI HTML
    const rowsMap = new Map();
    let maxRowSeen = 0;
    const cellRe = /<div\b([^>]*\bct="AL([TI])"[^>]*)>([\s\S]*?)<\/div>/gi;
    let cm;
    while ((cm = cellRe.exec(decoded)) !== null) {
      const attrs = cm[1] || "";
      if (/lsAbapList__image--type/i.test(attrs)) continue;
      const sidM = attrs.match(/"SID"\s*:\s*"wnd\[0\]\/usr\/lbl\[(\d+),(\d+)\]"/i);
      if (!sidM) continue;

      const col = parseInt(sidM[1], 10);
      const row = parseInt(sidM[2], 10);
      if (row > maxRowSeen) maxRowSeen = row;

      const isTotal = /urColorTotal/i.test(attrs);
      const isSubTotal = /SubTotal/i.test(attrs);
      let text = cleanSapCellText(cm[3].replace(/<[^>]+>/g, ""));
      let iconTitle = "";
      if (cm[2].toUpperCase() === "I") {
        const titleM = attrs.match(/\btitle="([^"]+)"/i);
        if (titleM && titleM[1]) {
          iconTitle = cleanSapCellText(titleM[1]);
        }
      }
      if (!text && !iconTitle && !isTotal) continue;

      if (!rowsMap.has(row)) rowsMap.set(row, []);
      rowsMap.get(row).push({
        col,
        row,
        text,
        iconTitle,
        isTotal,
        isSubTotal,
      });
    }

    // Check vertical scrollbar metadata to detect if SAP truncated bottom rows
    let scrollTotalRows = 0;
    const scrollRe = /id="[^"]*scroll[^"]*"[^>]*lsdata='([^']+)'/gi;
    let sm;
    while ((sm = scrollRe.exec(decoded)) !== null) {
      const ls = sm[1] || "";
      if (ls.includes('"ROW"')) {
        const totM = ls.match(/"10"\s*:\s*(\d+)/);
        if (totM) scrollTotalRows = Math.max(scrollTotalRows, parseInt(totM[1], 10));
      }
    }

    // Default British Council Egypt SAP FPL9 column layout (auto-calibrated from header row when present)
    const cols = {
      tl: 1,
      posted: 6,
      year: 17,
      ses: 22,
      course: 26,
      regNo: 67,
      cur: 78,
      debit: 82,
      credit: 94,
      open: 106,
      dueDate: 118,
      feeNo: 129,
      feeText: 142,
      docType: 163,
      main: 166,
      subT: 171,
      docNo: 176,
      clearing: 187,
    };

    const sortedRowNums = Array.from(rowsMap.keys()).sort((a, b) => a - b);
    let headerRowNum = -1;

    for (const rNum of sortedRowNums) {
      const rCells = rowsMap.get(rNum);
      const joined = rCells.map((c) => c.text).join(" | ");
      if (/\bPosted\b/i.test(joined) && (/\bDebit\b/i.test(joined) || /\bCredit\b/i.test(joined) || /\bClass\/Course\b/i.test(joined))) {
        headerRowNum = rNum;
        rCells.forEach((c) => {
          const t = c.text.toLowerCase();
          if (t === "tl") cols.tl = c.col;
          else if (t === "posted" || t === "pstng date") cols.posted = c.col;
          else if (t === "year") cols.year = c.col;
          else if (t === "ses") cols.ses = c.col;
          else if (t.includes("class/course") || t === "contract" || t.includes("course")) cols.course = c.col;
          else if (t.includes("reg.no")) cols.regNo = c.col;
          else if (t === "cur" || t === "crcy") cols.cur = c.col;
          else if (t === "debit") cols.debit = c.col;
          else if (t === "credit") cols.credit = c.col;
          else if (t === "open" || t.includes("open amount")) cols.open = c.col;
          else if (t.includes("due")) cols.dueDate = c.col;
          else if (t.includes("fee no")) cols.feeNo = c.col;
          else if (t.includes("fee text") || t === "text") cols.feeText = c.col;
          else if (t === "dt") cols.docType = c.col;
          else if (t === "main") cols.main = c.col;
          else if (t === "subt") cols.subT = c.col;
          else if (t === "document" || t.includes("doc. no")) cols.docNo = c.col;
          else if (t === "clearing" || t.includes("clrng")) cols.clearing = c.col;
        });
        break;
      }
    }

    function getCellAt(rCells, targetCol, tolLeft = 3, tolRight = 4) {
      let best = null;
      let bestDist = 999;
      for (const c of rCells) {
        if (c.col >= targetCol - tolLeft && c.col <= targetCol + tolRight) {
          const d = Math.abs(c.col - targetCol);
          if (d < bestDist && (c.text || c.iconTitle)) {
            best = c;
            bestDist = d;
          }
        }
      }
      return best;
    }

    let currency = "EGP";
    let hasTotalRow = false;
    let totalDebit = 0;
    let totalCredit = 0;
    let totalOpen = 0;
    const lineItems = [];

    for (const rNum of sortedRowNums) {
      const rCells = rowsMap.get(rNum);
      if (!rCells || rCells.length === 0) continue;

      const rowIsTotal = rCells.some((c) => c.isTotal);
      if (rowIsTotal) {
        hasTotalRow = true;
        const curCell = getCellAt(rCells, cols.cur, 2, 3) || rCells.find((c) => /^[A-Z]{3}$/.test(c.text));
        if (curCell && /^[A-Z]{3}$/.test(curCell.text)) currency = curCell.text;
        const debCell = getCellAt(rCells, cols.debit, 4, 5);
        const credCell = getCellAt(rCells, cols.credit, 4, 5);
        const openCell = getCellAt(rCells, cols.open, 4, 5);
        if (debCell && debCell.text) totalDebit += Math.abs(parseSapNumber(debCell.text));
        if (credCell && credCell.text) totalCredit += Math.abs(parseSapNumber(credCell.text));
        if (openCell && openCell.text) totalOpen += parseSapNumber(openCell.text);
        continue;
      }

      if (headerRowNum >= 0 && rNum <= headerRowNum) continue;
      if (headerRowNum < 0 && rNum < 12) continue;
      if (rCells.some((c) => c.isSubTotal)) continue;

      const postedDate = (getCellAt(rCells, cols.posted, 2, 3) || {}).text || "";
      const docNo = (getCellAt(rCells, cols.docNo, 2, 4) || {}).text || "";
      const debStr = (getCellAt(rCells, cols.debit, 4, 5) || {}).text || "";
      const credStr = (getCellAt(rCells, cols.credit, 4, 5) || {}).text || "";
      const openStr = (getCellAt(rCells, cols.open, 4, 5) || {}).text || "";

      if (!postedDate && !docNo && !debStr && !credStr && !openStr) continue;
      // Must look like a valid posting date or numeric amount row
      if (postedDate && !/^\d{2}[./-]\d{2}[./-]\d{4}$/.test(postedDate) && !debStr && !credStr && !openStr) continue;

      const rowCur = (getCellAt(rCells, cols.cur, 2, 3) || {}).text || "";
      if (/^[A-Z]{3}$/.test(rowCur)) currency = rowCur;

      const tlCell = getCellAt(rCells, cols.tl, 1, 2);
      const statusIcon = (tlCell && (tlCell.iconTitle || tlCell.text)) || "";
      const year = (getCellAt(rCells, cols.year, 2, 2) || {}).text || "";
      const session = (getCellAt(rCells, cols.ses, 2, 2) || {}).text || "";
      const classCourse = (getCellAt(rCells, cols.course, 2, 10) || {}).text || "";
      const regNo = (getCellAt(rCells, cols.regNo, 2, 4) || {}).text || "";
      const dueDate = (getCellAt(rCells, cols.dueDate, 2, 3) || {}).text || "";
      const feeNo = (getCellAt(rCells, cols.feeNo, 2, 4) || {}).text || "";
      const feeText = (getCellAt(rCells, cols.feeText, 2, 8) || {}).text || "";
      const docType = (getCellAt(rCells, cols.docType, 1, 2) || {}).text || "";
      const mainTrans = (getCellAt(rCells, cols.main, 1, 2) || {}).text || "";
      const subTrans = (getCellAt(rCells, cols.subT, 1, 2) || {}).text || "";
      const clearingDoc = (getCellAt(rCells, cols.clearing, 2, 4) || {}).text || "";

      const debitVal = Math.abs(parseSapNumber(debStr));
      const creditVal = Math.abs(parseSapNumber(credStr));
      const openVal = parseSapNumber(openStr);

      const isPaymentLine = Boolean(
        mainTrans === "9PAY" ||
        subTrans === "PAYM" ||
        /^(?:payment|down\s*payment|on[\s-]*account|refund|outgoing\s*payment)/i.test(feeText) ||
        (docType === "CP" || docType === "CS")
      );

      lineItems.push({
        rowIndex: rNum,
        statusIcon,
        postedDate,
        dateNum: parseSapDateToNum(postedDate),
        year,
        session,
        classCourse,
        regNo,
        currency: rowCur || currency,
        debit: debitVal,
        credit: creditVal,
        open: openVal,
        dueDate,
        feeNo,
        feeText,
        docType,
        mainTrans,
        subTrans,
        docNo,
        clearingDoc,
        isPaymentLine,
      });
    }

    // Fallback for legacy / simplified urColorTotal snippets without full ABAP list coordinates
    if (!hasTotalRow && lineItems.length === 0) {
      const totalMatches = Array.from(decoded.matchAll(/class="[^"]*urColorTotal[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span)>/gi));
      const totalTexts = totalMatches.map((m) => cleanSapCellText(m[1].replace(/<[^>]+>/g, ""))).filter(Boolean);
      const foundCur = totalTexts.find((t) => /^[A-Z]{3}$/.test(t));
      if (foundCur) currency = foundCur;
      const numberItems = totalTexts.filter((t) => /\d+[.,]\d{2}/.test(t));
      if (numberItems.length >= 3) {
        hasTotalRow = true;
        totalDebit = Math.abs(parseSapNumber(numberItems[0]));
        totalCredit = Math.abs(parseSapNumber(numberItems[1]));
        totalOpen = parseSapNumber(numberItems[2]);
      } else if (numberItems.length > 0) {
        hasTotalRow = true;
        totalOpen = parseSapNumber(numberItems[numberItems.length - 1]);
      }
    }

    // If line items were parsed but total row was off-screen, compute totals directly from line items
    if (!hasTotalRow && lineItems.length > 0) {
      totalDebit = Math.round(lineItems.reduce((s, it) => s + (it.debit || 0), 0) * 100) / 100;
      totalCredit = Math.round(lineItems.reduce((s, it) => s + (it.credit || 0), 0) * 100) / 100;
      totalOpen = Math.round(lineItems.reduce((s, it) => s + (it.open || 0), 0) * 100) / 100;
    }

    // Group payment clearing sub-items by SAP Payment Document # to reconstruct exact Payment Receipts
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
          methodLabel: mapPaymentDocType(it.docType),
          currency: it.currency || currency,
          sumCredit: 0,
          sumDebit: 0,
          openAmount: 0,
          coursesSet: new Set(),
          regSet: new Set(),
          feeTextsSet: new Set(),
          lineCount: 0,
          clearingDoc: it.clearingDoc || "",
        });
      }
      const grp = paymentGroups.get(key);
      grp.sumCredit += it.credit || 0;
      grp.sumDebit += it.debit || 0;
      grp.openAmount += it.open || 0;
      grp.lineCount += 1;
      if (it.classCourse) grp.coursesSet.add(it.classCourse);
      if (it.regNo) grp.regSet.add(it.regNo);
      if (it.feeText) grp.feeTextsSet.add(it.feeText);
      if (!grp.postedDate && it.postedDate) {
        grp.postedDate = it.postedDate;
        grp.dateNum = it.dateNum || 0;
      }
    });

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
          formattedAmount: formatMoneyAmount(Math.abs(netAmount), g.currency, false),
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

    const totalPaidNet = Math.round(payments.reduce((s, p) => s + p.netAmount, 0) * 100) / 100;
    const openItems = lineItems.filter((it) => Math.abs(it.open) >= 0.01);

    const open = Math.round(totalOpen * 100) / 100;
    const debit = Math.round(totalDebit * 100) / 100;
    const credit = Math.round(totalCredit * 100) / 100;
    const isCredit = open < -0.009;
    const isDebt = open > 0.009;
    const isSettled = !isCredit && !isDebt;
    const amount = Math.abs(open);
    const formatted = isSettled ? `0 ${currency}` : formatMoneyAmount(open, currency, true);
    const hasMoreRows = Boolean(!hasTotalRow && scrollTotalRows > 0 && maxRowSeen > 0 && scrollTotalRows > maxRowSeen);

    return {
      open,
      debit,
      credit,
      totalPaidNet,
      formattedTotalPaid: formatMoneyAmount(Math.max(0, totalPaidNet), currency, false),
      currency,
      isCredit,
      isDebt,
      isSettled,
      noPostingsYet: false,
      hasTotalRow,
      hasMoreRows,
      scrollTotalRows,
      maxRowSeen,
      amount,
      formatted,
      payments,
      openItems,
      lineItems,
      fetchedFromSap: hasTotalRow || lineItems.length > 0,
    };
  }

  function sortSameNameDuplicates(rows, cache = {}) {
    if (!Array.isArray(rows) || rows.length < 2) return rows;

    const nameCount = {};
    rows.forEach((r) => {
      const k = normalizeStudentName(r.fullName || `${r.firstName} ${r.lastName}`);
      nameCount[k] = (nameCount[k] || 0) + 1;
    });

    const hasSameName = Object.values(nameCount).some((c) => c > 1);
    if (!hasSameName) return rows; // Different names (siblings) -> preserve natural order!

    const grouped = {};
    const groupOrder = [];
    rows.forEach((r) => {
      const k = normalizeStudentName(r.fullName || `${r.firstName} ${r.lastName}`);
      if (!grouped[k]) {
        grouped[k] = [];
        groupOrder.push(k);
      }
      grouped[k].push(r);
    });

    const result = [];
    groupOrder.forEach((k) => {
      const group = grouped[k];
      if (group.length > 1) {
        // Sort duplicate accounts by Level Rank: highest rank FIRST (e.g. Beginner B > generic A0 > No Level)
        group.sort((a, b) => {
          const idA = String(a.studentNumber || "").padStart(10, "0");
          const idB = String(b.studentNumber || "").padStart(10, "0");
          const recA = cache[idA];
          const recB = cache[idB];
          const aProf = (recA && recA.profile) || a;
          const bProf = (recB && recB.profile) || b;
          const rankA = getLevelRank(aProf);
          const rankB = getLevelRank(bProf);
          return rankB - rankA;
        });
      }
      result.push(...group);
    });

    return result;
  }

  global.SAPClient = {
    BASE_SAP_URL,
    SAP_ORIGIN,
    DEFAULT_CONTROLS,
    decodeHtmlEntities,
    cleanSapCellText,
    sapEscape,
    parsePastedAuth,
    mergeCookies,
    buildLoadingPlaceholderBody,
    buildSearchEventQueue,
    buildLinkActivateQueue,
    buildBookingHistoryQueue,
    buildNotesPanelQueue,
    buildNoteCellSelectQueue,
    buildButtonPressQueue,
    buildPopupCloseQueue,
    findNoteControls,
    parseNotePopup,
    titleRevealsLevel,
    detectLevelFromNotesText,
    applySapDeltaUpdates,
    discoverSearchControls,
    parseSearchResults,
    parseStudentDetailScreen,
    parseNotesScreen,
    parseBookingHistoryScreen,
    parseRecommendedAcademicLevel,
    parseSapNumber,
    parseAccountBalance,
    formatStudentName,
    normalizeStudentName,
    getLevelRank,
    sortSameNameDuplicates,
    parseSapDateToNum,
  };
})(window);