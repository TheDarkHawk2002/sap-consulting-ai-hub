const cds = require("@sap/cds");

/**
 * Clean-Core Read-Only Tool-Calling SAP Consulting AI Agent.
 * - Executes strictly read-only CDS/OData queries against the SAP CAP database.
 * - Never performs unapproved writes; instead generates Human-in-the-Loop AIProposals.
 * - Works 100% deterministically without external API keys (local_sap_agent),
 *   and optionally upgrades prose synthesis via OPENAI_API_KEY (openai_sap_agent).
 */

async function runTool(step, toolName, odataEntity, queryFn, trace) {
  const t0 = Date.now();
  const rows = await queryFn();
  const durationMs = Math.max(1, Date.now() - t0);
  const preview = JSON.stringify(rows.slice(0, 2)).slice(0, 190);
  trace.push({
    step,
    toolName,
    odataEntity,
    durationMs,
    recordsFound: rows.length,
    preview: rows.length > 0 ? `${preview}${preview.length >= 190 ? "..." : ""}` : "[]",
  });
  return rows;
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
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "Du bist ein präziser SAP-Consulting-KI-Copilot (S/4HANA MM, EWM, IS-U, BTP Clean Core). " +
              "Nutze AUSSCHLIESSLICH die gelieferten Tool-Ergebnisse. Erfinde keine Belegnummern oder Beträge. " +
              "Antworte als JSON mit: summary (string, 2-3 deutsche Sätze) und findings (Array aus 3-4 kurzen deutschen Stichpunkten).",
          },
          {
            role: "user",
            content: `Frage: ${question}\n\nSAP-Tool-Daten:\n${JSON.stringify(structuredContext)}`,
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
  const trace = [];

  // Tool 1: SAP MM Delayed / Unapproved Purchase Orders
  const delayedOrders = await runTool(
    1,
    "query_mm_delayed_orders",
    "PurchaseOrders",
    () =>
      SELECT.from(PurchaseOrders)
        .where({ ...whereClient, approvalStatus: "PENDING" })
        .orderBy("delayDays desc"),
    trace
  );

  // Tool 2: SAP EWM / MM Stock Bottlenecks
  const criticalStocks = await runTool(
    2,
    "query_ewm_stock_bottlenecks",
    "WarehouseStocks",
    () =>
      SELECT.from(WarehouseStocks)
        .where({ ...whereClient, stockStatus: { in: ["CRITICAL", "LOW"] } })
        .orderBy("availableQty asc"),
    trace
  );

  // Tool 3: SAP IS-U Meter-to-Cash Billing Blocks
  const blockedIsu = await runTool(
    3,
    "query_isu_billing_blocks",
    "MeterToCashCases",
    () =>
      SELECT.from(MeterToCashCases)
        .where({ ...whereClient, status: "BLOCKED" })
        .orderBy("blockedAmount desc"),
    trace
  );

  // Tool 4: SAP Consulting Delivery Tickets with SLA Risk
  const slaTickets = await runTool(
    4,
    "query_consulting_sla_risks",
    "ConsultingTickets",
    () =>
      SELECT.from(ConsultingTickets)
        .where({ ...whereClient, status: { in: ["OPEN", "IN_PROGRESS"] } })
        .orderBy("priority asc", "ageHours desc"),
    trace
  );

  // Tool 5: Human-in-the-Loop Proposal Generator (deduplicated against already pending proposals)
  const existingPending = await SELECT.from(AIProposals).where({ status: "PENDING_APPROVAL" });
  const pendingKeys = new Set(existingPending.map((p) => `${p.targetEntity}:${p.targetKey}`));

  const candidateProposals = [];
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
      rationale: `Bestand (${topStock.availableQty} ${topStock.unit}) liegt deutlich unter Sicherheitsbestand (${topStock.safetyStock} ${topStock.unit}) in Werk ${topStock.plant}/${topStock.storageLocation}.`,
      estimatedImpact: `Verhindert Lagerabriss bei ${topStock.materialName}`,
      status: "PENDING_APPROVAL",
      criticality: 1,
    });
  }
  if (blockedIsu.length > 0) {
    const topIsu = blockedIsu[0];
    candidateProposals.push({
      clientCode: topIsu.client_code,
      targetEntity: "MeterToCashCases",
      targetKey: topIsu.caseId,
      actionType: "RELEASE_ISU_BLOCK",
      title: `IS-U Abrechnungssperre ${topIsu.caseId} zur Prüfung freigeben`,
      rationale: `${topIsu.issueType} blockiert ${Number(topIsu.blockedAmount).toLocaleString("de-DE")} € seit ${topIsu.daysBlocked} Tagen (${topIsu.customerSegment}).`,
      estimatedImpact: `Sichert ${Number(topIsu.blockedAmount).toLocaleString("de-DE")} € Cashflow`,
      status: "PENDING_APPROVAL",
      criticality: 1,
    });
  }
  const urgentTicket = slaTickets.find((t) => t.slaBreachRisk);
  if (urgentTicket) {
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
    step: 5,
    toolName: "evaluate_governance_proposals",
    odataEntity: "AIProposals",
    durationMs: 2,
    recordsFound: createdOrActive.length,
    preview: `${createdOrActive.length} Human-in-the-Loop Vorschläge bereit (0 automatische Schreibbuchungen)`,
  });

  const delayedSum = delayedOrders.reduce((acc, r) => acc + Number(r.netValueEur || 0), 0);
  const blockedIsuSum = blockedIsu.reduce((acc, r) => acc + Number(r.blockedAmount || 0), 0);
  const slaRiskCount = slaTickets.filter((t) => t.slaBreachRisk).length;

  const llm = await tryOpenAiSynthesis(question, {
    scope,
    delayedOrdersCount: delayedOrders.length,
    delayedOrdersValueEur: delayedSum,
    criticalStocksCount: criticalStocks.length,
    blockedIsuCount: blockedIsu.length,
    blockedIsuValueEur: blockedIsuSum,
    slaRiskCount,
    proposals: createdOrActive.map((p) => p.title),
  });

  const mode = llm ? "openai_sap_agent" : "local_sap_agent";
  const summary =
    llm?.summary ||
    `Im Bereich „${scope === "ALL" ? "Alle Mandanten" : scope}“ wurden ${delayedOrders.length} offene MM-Bestellungen (${delayedSum.toLocaleString("de-DE")} €), ` +
      `${criticalStocks.length} kritische EWM-Lagerbestände, ${blockedIsu.length} blockierte IS-U Meter-to-Cash-Fälle (${blockedIsuSum.toLocaleString("de-DE")} €) ` +
      `sowie ${slaRiskCount} SLA-kritische Consulting-Tickets identifiziert. Alle ${createdOrActive.length} Handlungsvorschläge warten gemäß Clean-Core-Governance auf Berater-Freigabe.`;

  const findings = llm?.findings || [
    `SAP MM: ${delayedOrders.length} Bestellungen warten auf Freigabe (höchster Verzug: ${delayedOrders[0] ? `${delayedOrders[0].poNumber} mit ${delayedOrders[0].delayDays} Tagen` : "kein Verzug"}).`,
    `SAP EWM: ${criticalStocks.length} Materialien unter Sicherheitsbestand (${criticalStocks[0] ? `${criticalStocks[0].materialId} nur ${criticalStocks[0].availableQty}/${criticalStocks[0].safetyStock} ${criticalStocks[0].unit}` : "alle Bestände stabil"}).`,
    `SAP IS-U (Meter-to-Cash): ${blockedIsu.length} Abrechnungsblockaden mit ${blockedIsuSum.toLocaleString("de-DE")} € offenem Cashflow-Risiko.`,
    `Consulting Delivery: ${slaRiskCount} P1-Tickets mit akutem SLA-Risiko (${slaTickets.length} offene Tickets insgesamt).`,
  ];

  const latencyMs = Math.max(1, Date.now() - started);
  const auditId = cds.utils.uuid();

  await INSERT.into(AgentAuditLogs).entries({
    ID: auditId,
    question: (question || "Gesamtstatus & Handlungsbedarf analysieren").slice(0, 400),
    clientScope: scope,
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
    question: question || "Gesamtstatus & Handlungsbedarf analysieren",
    clientScope: scope,
    summary,
    findings,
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
    governance: "Clean-Core Read-Only Agent · Human-in-the-Loop Pflicht vor jeder SAP-Buchung · Vollständiges Audit-Log",
  };
}

module.exports = { executeSapCopilot };
