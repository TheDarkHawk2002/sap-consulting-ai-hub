const cds = require("@sap/cds");

/**
 * Clean-Core Read-Only Tool-Calling SAP Consulting AI Agent.
 * - Question- & Document-ID-aware routing (executes only relevant CDS tools).
 * - Domain-accurate SAP IS-U / BPEM rules: NEVER blindly releases implausible
 *   meter jumps (>35% deviation -> requests check reading / estimation EL28 instead).
 * - Generates Human-in-the-Loop AIProposals + ready-to-copy Consultant Brief.
 */

function detectIntent(question) {
  const q = String(question || "").trim();
  const low = q.toLowerCase();

  // Direct SAP document ID detection
  const docMatch = q.match(/\b(ISU-\d{4}-\d{3}|45\d{8}|MAT-\d{5}|INC-\d{4})\b/i);
  if (docMatch) {
    return { intent: "DOC_LOOKUP", docId: docMatch[1].toUpperCase() };
  }

  const mentionsIsu = /is-u|\bisu\b|meter[- ]to[- ]cash|mako|utilmd|bpem|emma|plausib|zähler|zaehler|abrechn|malo|melo/.test(low);
  const mentionsEwm = /\bewm\b|lager|bestand|logistik|ruhrlog|sicherheitsbestand|scanner/.test(low);
  const mentionsMm = /bestell|lieferverzug|lieferant|\bmm\b|ekko|beschaffung/.test(low);
  const mentionsSla = /\bsla\b|ticket|\bp1\b|eskal|delivery|\bams\b/.test(low);

  const domainHits = [mentionsIsu, mentionsEwm || mentionsMm, mentionsSla].filter(Boolean).length;
  if (domainHits >= 2 || /gesamt|überblick|alle module|engpässe/.test(low)) {
    return { intent: "OVERVIEW", docId: null };
  }
  if (mentionsIsu) return { intent: "ISU_M2C", docId: null };
  if (mentionsEwm) return { intent: "LOGISTICS_EWM", docId: null };
  if (mentionsMm) return { intent: "MM_ORDERS", docId: null };
  if (mentionsSla) return { intent: "SLA_TICKETS", docId: null };
  return { intent: "OVERVIEW", docId: null };
}

async function runTool(step, toolName, odataEntity, queryFn, trace) {
  const t0 = Date.now();
  const rows = await queryFn();
  const durationMs = Math.max(1, Date.now() - t0);
  const arr = Array.isArray(rows) ? rows : rows ? [rows] : [];
  const preview = JSON.stringify(arr.slice(0, 2)).slice(0, 180);
  trace.push({
    step,
    toolName,
    odataEntity,
    durationMs,
    recordsFound: arr.length,
    preview: arr.length > 0 ? `${preview}${preview.length >= 180 ? "..." : ""}` : "[]",
  });
  return arr;
}

function buildIsuProposal(c) {
  const amt = Number(c.blockedAmount).toLocaleString("de-DE");
  if (c.bpemCategory === "PLAUSIBILITY_JUMP" || Number(c.deviationPct) > 35) {
    return {
      clientCode: c.client_code,
      targetEntity: "MeterToCashCases",
      targetKey: c.caseId,
      actionType: "REQUEST_CHECK_READING",
      title: `BPEM ${c.caseId}: Kontrollablesung / Schätzung (EL28) anfordern`,
      rationale: `Abweichung +${c.deviationPct} % (${Number(c.currentReadingKwh).toLocaleString("de-DE")} vs. ${Number(c.prevYearKwh).toLocaleString("de-DE")} kWh Vorjahr). NICHT blind freigeben – akutes Risiko einer ${amt} € Falschrechnung!`,
      estimatedImpact: `Verhindert ${amt} € Falschabrechnung & Storno`,
      status: "PENDING_APPROVAL",
      criticality: 1,
    };
  }
  if (c.bpemCategory === "UTILMD_CONFLICT") {
    return {
      clientCode: c.client_code,
      targetEntity: "MeterToCashCases",
      targetKey: c.caseId,
      actionType: "OPEN_MAKO_CLARIFICATION",
      title: `MaKo ${c.caseId}: UTILMD-Klärungsfall an Netzbetreiber senden (Frist ${c.makoDeadlineHours}h!)`,
      rationale: `${c.issueType} blockiert ${amt} € seit ${c.daysBlocked} Tagen. BNetzA-/MaKo-Frist läuft in ${c.makoDeadlineHours}h ab!`,
      estimatedImpact: `Wahrt MaKo-Frist & entblockt ${amt} €`,
      status: "PENDING_APPROVAL",
      criticality: 1,
    };
  }
  if (c.bpemCategory === "METER_SWAP_PENDING") {
    return {
      clientCode: c.client_code,
      targetEntity: "MeterToCashCases",
      targetKey: c.caseId,
      actionType: "VERIFY_METER_SWAP",
      title: `Gerätewechsel ${c.caseId}: Zählerdaten (EG31) prüfen & abrechnen`,
      rationale: `Plausible Abweichung (+${c.deviationPct} %) nach iMSys-Zählerwechsel (${amt} € blockiert). Nach EG31-Check abrechnungsfähig.`,
      estimatedImpact: `Entblockt ${amt} € Gewerbe-Abrechnung`,
      status: "PENDING_APPROVAL",
      criticality: 2,
    };
  }
  return {
    clientCode: c.client_code,
    targetEntity: "MeterToCashCases",
    targetKey: c.caseId,
    actionType: "RELEASE_ISU_BLOCK",
    title: `IS-U ${c.caseId}: Plausiblen Verbrauch (+${c.deviationPct} %) zur Abrechnung (ERCH) freigeben`,
    rationale: `Historisch plausible Abweichung (${Number(c.currentReadingKwh).toLocaleString("de-DE")} vs. ${Number(c.prevYearKwh).toLocaleString("de-DE")} kWh). Freigabe zur Fakturierung (INVOIC/FI-CA) empfohlen.`,
    estimatedImpact: `Sichert ${amt} € pünktlichen Cashflow`,
    status: "PENDING_APPROVAL",
    criticality: 2,
  };
}

async function tryOpenAiSynthesis(question, structuredContext) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.15,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "Du bist ein erfahrener SAP S/4HANA & IS-U Utilities Berater-Copilot (Clean Core). " +
              "Nutze AUSSCHLIESSLICH die gelieferten Tool-Daten. Erfinde keine Zahlen oder Belege. " +
              "Wichtig: Ein unplausibler Zählerstandssprung (>35%) darf NIEMALS blind freigegeben werden (Kontrollablesung EL28!). " +
              "Antworte als JSON: summary (string, 2-3 deutsche Sätze), findings (Array aus 3-4 kurzen Punkten).",
          },
          {
            role: "user",
            content: `Frage: ${question}\n\nDaten:\n${JSON.stringify(structuredContext)}`,
          },
        ],
      }),
    });
    if (!res.ok) return null;
    const body = await res.json();
    const parsed = JSON.parse(body.choices?.[0]?.message?.content || "{}");
    if (typeof parsed.summary === "string" && Array.isArray(parsed.findings)) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

async function executeSapCopilot(dbEntities, question, clientCode) {
  const started = Date.now();
  const { PurchaseOrders, WarehouseStocks, MeterToCashCases, ConsultingTickets, AIProposals, AgentAuditLogs } =
    dbEntities;

  const scope = clientCode && clientCode !== "ALL" ? clientCode : "ALL";
  const whereClient = scope === "ALL" ? {} : { client_code: scope };
  const { intent, docId } = detectIntent(question);
  const trace = [];
  let stepCounter = 1;

  let delayedOrders = [];
  let criticalStocks = [];
  let blockedIsu = [];
  let slaTickets = [];
  const candidateProposals = [];

  if (intent === "DOC_LOOKUP" && docId) {
    if (docId.startsWith("ISU-")) {
      blockedIsu = await runTool(
        stepCounter++,
        "lookup_isu_bpem_case",
        "MeterToCashCases",
        () => SELECT.from(MeterToCashCases).where({ caseId: docId }),
        trace
      );
      if (blockedIsu[0] && blockedIsu[0].status === "BLOCKED") {
        candidateProposals.push(buildIsuProposal(blockedIsu[0]));
      }
    } else if (docId.startsWith("45")) {
      delayedOrders = await runTool(
        stepCounter++,
        "lookup_mm_purchase_order",
        "PurchaseOrders",
        () => SELECT.from(PurchaseOrders).where({ poNumber: docId }),
        trace
      );
      if (delayedOrders[0] && delayedOrders[0].approvalStatus === "PENDING") {
        const po = delayedOrders[0];
        candidateProposals.push({
          clientCode: po.client_code,
          targetEntity: "PurchaseOrders",
          targetKey: po.poNumber,
          actionType: "APPROVE_PO",
          title: `MM-Bestellung ${po.poNumber} freigeben (${po.vendorName})`,
          rationale: `${po.delayDays} Tage Verzug · ${Number(po.netValueEur).toLocaleString("de-DE")} € (${po.materialGroup}).`,
          estimatedImpact: `Entblockt ${Number(po.netValueEur).toLocaleString("de-DE")} € Beschaffung`,
          status: "PENDING_APPROVAL",
          criticality: 1,
        });
      }
    } else if (docId.startsWith("MAT-")) {
      criticalStocks = await runTool(
        stepCounter++,
        "lookup_ewm_material_stock",
        "WarehouseStocks",
        () => SELECT.from(WarehouseStocks).where({ materialId: docId }),
        trace
      );
      if (criticalStocks[0] && ["CRITICAL", "LOW"].includes(criticalStocks[0].stockStatus)) {
        const s = criticalStocks[0];
        candidateProposals.push({
          clientCode: s.client_code,
          targetEntity: "WarehouseStocks",
          targetKey: s.materialId,
          actionType: "REPLENISH_STOCK",
          title: `EWM-Nachbestellung für ${s.materialId} auslösen (+${s.reorderQty} ${s.unit})`,
          rationale: `Bestand (${s.availableQty} ${s.unit}) unter Sicherheitsbestand (${s.safetyStock} ${s.unit}) in ${s.plant}/${s.storageLocation}.`,
          estimatedImpact: `Verhindert Lagerabriss bei ${s.materialName}`,
          status: "PENDING_APPROVAL",
          criticality: 1,
        });
      }
    } else if (docId.startsWith("INC-")) {
      slaTickets = await runTool(
        stepCounter++,
        "lookup_consulting_ticket",
        "ConsultingTickets",
        () => SELECT.from(ConsultingTickets).where({ ticketId: docId }),
        trace
      );
      if (slaTickets[0] && slaTickets[0].slaBreachRisk) {
        const t = slaTickets[0];
        candidateProposals.push({
          clientCode: t.client_code,
          targetEntity: "ConsultingTickets",
          targetKey: t.ticketId,
          actionType: "ESCALATE_TICKET",
          title: `P1-Ticket ${t.ticketId} (${t.sapModule}) an Senior-Lead eskalieren`,
          rationale: `Läuft seit ${t.ageHours}h mit akutem SLA-Verletzungsrisiko.`,
          estimatedImpact: "Schützt Kunden-SLA",
          status: "PENDING_APPROVAL",
          criticality: 2,
        });
      }
    }
  } else {
    // Module-targeted or full overview execution
    if (intent === "OVERVIEW" || intent === "MM_ORDERS" || intent === "LOGISTICS_EWM") {
      delayedOrders = await runTool(
        stepCounter++,
        "query_mm_delayed_orders",
        "PurchaseOrders",
        () =>
          SELECT.from(PurchaseOrders)
            .where({ ...whereClient, approvalStatus: "PENDING" })
            .orderBy("delayDays desc"),
        trace
      );
    }
    if (intent === "OVERVIEW" || intent === "LOGISTICS_EWM") {
      criticalStocks = await runTool(
        stepCounter++,
        "query_ewm_stock_bottlenecks",
        "WarehouseStocks",
        () =>
          SELECT.from(WarehouseStocks)
            .where({ ...whereClient, stockStatus: { in: ["CRITICAL", "LOW"] } })
            .orderBy("availableQty asc"),
        trace
      );
    }
    if (intent === "OVERVIEW" || intent === "ISU_M2C") {
      blockedIsu = await runTool(
        stepCounter++,
        "query_isu_bpem_cases",
        "MeterToCashCases",
        () =>
          SELECT.from(MeterToCashCases)
            .where({ ...whereClient, status: "BLOCKED" })
            .orderBy("makoDeadlineHours asc", "blockedAmount desc"),
        trace
      );
    }
    if (intent === "OVERVIEW" || intent === "SLA_TICKETS" || intent === "ISU_M2C") {
      slaTickets = await runTool(
        stepCounter++,
        "query_consulting_sla_risks",
        "ConsultingTickets",
        () =>
          SELECT.from(ConsultingTickets)
            .where({ ...whereClient, status: { in: ["OPEN", "IN_PROGRESS"] } })
            .orderBy("priority asc", "ageHours desc"),
        trace
      );
    }

    if (delayedOrders.length > 0) {
      const topPo = delayedOrders[0];
      candidateProposals.push({
        clientCode: topPo.client_code,
        targetEntity: "PurchaseOrders",
        targetKey: topPo.poNumber,
        actionType: "APPROVE_PO",
        title: `MM-Bestellung ${topPo.poNumber} freigeben (${topPo.vendorName})`,
        rationale: `${topPo.delayDays} Tage Lieferverzug bei ${Number(topPo.netValueEur).toLocaleString("de-DE")} € Nettowert (${topPo.materialGroup}).`,
        estimatedImpact: `Entblockt ${Number(topPo.netValueEur).toLocaleString("de-DE")} € Beschaffung`,
        status: "PENDING_APPROVAL",
        criticality: 1,
      });
    }
    if (criticalStocks.length > 0) {
      const topStock = criticalStocks[0];
      candidateProposals.push({
        clientCode: topStock.client_code,
        targetEntity: "WarehouseStocks",
        targetKey: topStock.materialId,
        actionType: "REPLENISH_STOCK",
        title: `EWM-Nachbestellung für ${topStock.materialId} auslösen (+${topStock.reorderQty} ${topStock.unit})`,
        rationale: `Bestand (${topStock.availableQty} ${topStock.unit}) unter Sicherheitsbestand (${topStock.safetyStock} ${topStock.unit}) in ${topStock.plant}/${topStock.storageLocation}.`,
        estimatedImpact: `Verhindert Lagerabriss bei ${topStock.materialName}`,
        status: "PENDING_APPROVAL",
        criticality: 1,
      });
    }
    if (blockedIsu.length > 0) {
      // In IS-U mode surface up to 3 differentiated BPEM proposals; in overview surface the top 2 (MaKo urgent + Plausibility jump)
      const limit = intent === "ISU_M2C" ? 3 : 2;
      for (const c of blockedIsu.slice(0, limit)) {
        candidateProposals.push(buildIsuProposal(c));
      }
    }
    const urgentTicket = slaTickets.find((t) => t.slaBreachRisk);
    if (urgentTicket && (intent === "OVERVIEW" || intent === "SLA_TICKETS")) {
      candidateProposals.push({
        clientCode: urgentTicket.client_code,
        targetEntity: "ConsultingTickets",
        targetKey: urgentTicket.ticketId,
        actionType: "ESCALATE_TICKET",
        title: `P1-Ticket ${urgentTicket.ticketId} (${urgentTicket.sapModule}) an Senior-Lead eskalieren`,
        rationale: `Ticket „${urgentTicket.title}“ läuft seit ${urgentTicket.ageHours}h mit akutem SLA-Verletzungsrisiko.`,
        estimatedImpact: "Schützt Kunden-SLA & vermeidet Pönale",
        status: "PENDING_APPROVAL",
        criticality: 2,
      });
    }
  }

  // Deduplicate proposals against existing pending ones
  const existingPending = await SELECT.from(AIProposals).where({ status: "PENDING_APPROVAL" });
  const pendingKeys = new Set(existingPending.map((p) => `${p.targetEntity}:${p.targetKey}`));
  const createdOrActive = [];

  for (const prop of candidateProposals) {
    const key = `${prop.targetEntity}:${prop.targetKey}`;
    if (!pendingKeys.has(key)) {
      const id = cds.utils.uuid();
      await INSERT.into(AIProposals).entries({ ID: id, ...prop });
      createdOrActive.push({ ID: id, ...prop });
      pendingKeys.add(key);
    } else {
      const match = existingPending.find((p) => p.targetEntity === prop.targetEntity && p.targetKey === prop.targetKey);
      if (match) createdOrActive.push(match);
    }
  }

  trace.push({
    step: stepCounter++,
    toolName: "evaluate_bpem_and_governance_rules",
    odataEntity: "AIProposals",
    durationMs: 2,
    recordsFound: createdOrActive.length,
    preview: `Intent=${intent} · ${createdOrActive.length} differenzierte Human-in-the-Loop Vorschläge (0 blinde Buchungen)`,
  });

  // Build intent-specific grounded summary & findings
  const delayedSum = delayedOrders.reduce((acc, r) => acc + Number(r.netValueEur || 0), 0);
  const blockedIsuSum = blockedIsu.reduce((acc, r) => acc + Number(r.blockedAmount || 0), 0);
  const slaRiskCount = slaTickets.filter((t) => t.slaBreachRisk).length;

  let defaultSummary = "";
  let defaultFindings = [];

  if (intent === "DOC_LOOKUP" && docId) {
    if (blockedIsu[0]) {
      const c = blockedIsu[0];
      defaultSummary = `Einzelprüfung für IS-U Fall ${c.caseId} (MaLo ${c.meteringPoint}): ${c.issueType}. Blockiert ${Number(c.blockedAmount).toLocaleString("de-DE")} € seit ${c.daysBlocked} Tagen (MaKo-Frist: ${c.makoDeadlineHours}h). Empfehlung: ${c.recommendedAction}.`;
      defaultFindings = [
        `Vorjahresvergleich: ${Number(c.currentReadingKwh).toLocaleString("de-DE")} kWh aktuell vs. ${Number(c.prevYearKwh).toLocaleString("de-DE")} kWh Vorjahr (Abweichung: +${c.deviationPct} %).`,
        `Prozessschritt: ${c.processStep} · BPEM-Kategorie: ${c.bpemCategory} · Status: ${c.status}.`,
        `Governance-Schutz: Bei Abweichung > 35 % wird KEINE Abrechnungsfreigabe vorgeschlagen, sondern eine Kontrollablesung/Schätzung (EL28).`,
      ];
    } else if (delayedOrders[0]) {
      const o = delayedOrders[0];
      defaultSummary = `Einzelprüfung für MM-Bestellung ${o.poNumber} (${o.vendorName}, Werk ${o.plant}): Nettowert ${Number(o.netValueEur).toLocaleString("de-DE")} €, Verzug ${o.delayDays} Tage, Status ${o.approvalStatus}.`;
      defaultFindings = [
        `Materialgruppe: ${o.materialGroup} · Liefertermin: ${o.deliveryDate}.`,
        `Notiz aus S/4HANA: ${o.notes || "keine"}.`,
      ];
    } else if (criticalStocks[0]) {
      const s = criticalStocks[0];
      defaultSummary = `Einzelprüfung für EWM-Material ${s.materialId} (${s.materialName}): Bestand ${s.availableQty} ${s.unit} bei Sicherheitsbestand ${s.safetyStock} ${s.unit} in ${s.plant}/${s.storageLocation} (Status: ${s.stockStatus}).`;
      defaultFindings = [`Empfohlene Nachbestellmenge: +${s.reorderQty} ${s.unit}.`];
    } else if (slaTickets[0]) {
      const t = slaTickets[0];
      defaultSummary = `Einzelprüfung für Ticket ${t.ticketId} (${t.sapModule}, ${t.priority}): „${t.title}“ — Alter ${t.ageHours}h, Status ${t.status}, SLA-Risiko: ${t.slaBreachRisk ? "JA" : "Nein"}.`;
      defaultFindings = [`Zuständiger Berater: ${t.consultant} · Mandant: ${t.client_code}.`];
    } else {
      defaultSummary = `Beleg ${docId} wurde in der CAP-Datenbank nicht gefunden. Bitte Belegnummer prüfen.`;
      defaultFindings = [`Geprüfte ID: ${docId} (0 Treffer).`];
    }
  } else if (intent === "ISU_M2C") {
    if (blockedIsu.length === 0) {
      defaultSummary = `IS-U Meter-to-Cash Fokus (${scope}): Keine offenen blockierten BPEM-Fälle im gewählten Mandanten.`;
      defaultFindings = [`Geprüfter Mandant: ${scope} · 0 offene Abrechnungssperren.`];
    } else {
      const urgentMako = blockedIsu.filter((c) => Number(c.makoDeadlineHours) <= 24);
      const jumps = blockedIsu.filter((c) => Number(c.deviationPct) > 35);
      const parts = [];
      if (urgentMako.length > 0) parts.push(`${urgentMako.length} Fall mit dringender MaKo-Frist ≤24h (${urgentMako[0].caseId})`);
      if (jumps.length > 0) parts.push(`${jumps.length} extremer Zählerstandssprung (+${jumps[0].deviationPct} %, bewusst NICHT blind freigegeben)`);
      const detail = parts.length > 0 ? `: ${parts.join(" und ")}.` : ".";
      defaultSummary = `IS-U Meter-to-Cash Fokus (${blockedIsu.length} blockierte Fälle, ${blockedIsuSum.toLocaleString("de-DE")} €)${detail}`;
      defaultFindings = blockedIsu.map(
        (c) =>
          `${c.caseId} (${c.bpemCategory}): +${c.deviationPct} % Abw. · ${Number(c.blockedAmount).toLocaleString("de-DE")} € · Frist ${c.makoDeadlineHours}h → ${c.recommendedAction}`
      );
    }
  } else if (intent === "LOGISTICS_EWM" || intent === "MM_ORDERS") {
    defaultSummary = `Logistik & Beschaffung (${scope}): ${delayedOrders.length} offene MM-Bestellungen (${delayedSum.toLocaleString("de-DE")} €) und ${criticalStocks.length} kritische EWM-Bestände unter Sicherheitsbestand.`;
    defaultFindings = [
      ...delayedOrders.slice(0, 2).map((o) => `MM ${o.poNumber} (${o.vendorName}): ${o.delayDays}T Verzug · ${Number(o.netValueEur).toLocaleString("de-DE")} €`),
      ...criticalStocks.slice(0, 2).map((s) => `EWM ${s.materialId} (${s.materialName}): ${s.availableQty}/${s.safetyStock} ${s.unit} in ${s.plant}/${s.storageLocation}`),
    ];
  } else if (intent === "SLA_TICKETS") {
    defaultSummary = `Consulting Delivery SLA-Check: ${slaRiskCount} P1-Tickets mit akutem SLA-Verletzungsrisiko (${slaTickets.length} offene Tickets insgesamt).`;
    defaultFindings = slaTickets.map(
      (t) => `${t.ticketId} [${t.sapModule} · ${t.priority}]: ${t.title} (${t.ageHours}h, Berater: ${t.consultant}${t.slaBreachRisk ? " · SLA-RISIKO!" : ""})`
    );
  } else {
    defaultSummary =
      `Mandanten-Gesamtcheck (${scope === "ALL" ? "Alle 3 Mandanten" : scope}): ${delayedOrders.length} offene MM-Bestellungen (${delayedSum.toLocaleString("de-DE")} €), ` +
      `${criticalStocks.length} kritische EWM-Bestände, ${blockedIsu.length} IS-U Meter-to-Cash BPEM-Fälle (${blockedIsuSum.toLocaleString("de-DE")} €) ` +
      `und ${slaRiskCount} SLA-kritische P1-Tickets. Alle ${createdOrActive.length} differenzierten Handlungsvorschläge warten auf Berater-Freigabe.`;
    defaultFindings = [
      `SAP IS-U / BPEM: ${blockedIsu.length} Fälle (${blockedIsuSum.toLocaleString("de-DE")} €) – Plausibilitätsfehler (>35 %) werden als Kontrollablesung (EL28) statt blindem Freigeben eingestuft.`,
      `SAP MM: ${delayedOrders.length} Bestellungen offen (höchster Verzug: ${delayedOrders[0] ? `${delayedOrders[0].poNumber}, ${delayedOrders[0].delayDays}T` : "0"}).`,
      `SAP EWM: ${criticalStocks.length} Materialien unter Sicherheitsbestand (${criticalStocks[0] ? `${criticalStocks[0].materialId}: ${criticalStocks[0].availableQty}/${criticalStocks[0].safetyStock} ${criticalStocks[0].unit}` : "stabil"}).`,
      `Consulting Delivery: ${slaRiskCount} P1-Tickets mit SLA-Risiko (${slaTickets.length} offen).`,
    ];
  }

  const llm = await tryOpenAiSynthesis(question, {
    intent,
    scope,
    delayedOrders: delayedOrders.slice(0, 3),
    criticalStocks: criticalStocks.slice(0, 3),
    blockedIsu: blockedIsu.slice(0, 4),
    slaTickets: slaTickets.slice(0, 3),
    proposals: createdOrActive.map((p) => p.title),
  });

  const mode = llm ? "openai_sap_agent" : "local_sap_agent";
  const summary = llm?.summary || defaultSummary;
  const findings = llm?.findings || defaultFindings;

  // Ready-to-copy Consulting Brief for real consultant daily work (Jour-Fixe / Kunden-Mail / Ticket-Notiz)
  const consultantDraft = [
    `Betreff: SAP Status-Update (${intent} · Mandant: ${scope})`,
    "",
    summary,
    "",
    "Empfohlene nächste Schritte (4-Augen-Freigabe erforderlich):",
    ...createdOrActive.map((p, i) => `${i + 1}. ${p.title} — ${p.estimatedImpact}`),
    "",
    "Quelle: SAP Consulting AI Hub (Clean-Core CAP Read-Only Analyse)",
  ].join("\n");

  const latencyMs = Math.max(1, Date.now() - started);
  const auditId = cds.utils.uuid();

  await INSERT.into(AgentAuditLogs).entries({
    ID: auditId,
    question: (question || "Gesamtstatus analysieren").slice(0, 400),
    clientScope: `${scope}/${intent}`,
    mode,
    latencyMs,
    toolsExecuted: trace.length,
    proposalsCount: createdOrActive.length,
    summary: summary.slice(0, 1200),
    toolTraceJson: JSON.stringify(trace),
  });

  return {
    auditId,
    mode,
    detectedIntent: intent,
    question: question || "Gesamtstatus analysieren",
    clientScope: scope,
    summary,
    findings,
    consultantDraft,
    proposals: createdOrActive.map((p) => ({
      ID: p.ID,
      targetEntity: p.targetEntity,
      targetKey: p.targetKey,
      actionType: p.actionType,
      title: p.title,
      rationale: p.rationale,
      estimatedImpact: p.estimatedImpact,
      status: p.status,
    })),
    toolTrace: trace,
    latencyMs,
    governance: "Clean-Core Read-Only Agent · Fachliche BPEM-Regeln (kein blindes Freigeben bei >35% Sprung) · 4-Augen-Prinzip",
  };
}

module.exports = { executeSapCopilot };
