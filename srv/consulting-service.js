const cds = require("@sap/cds");
const { executeSapCopilot } = require("./agent/sapAgent");

module.exports = cds.service.impl(async function () {
  const {
    Clients,
    PurchaseOrders,
    WarehouseStocks,
    MeterToCashCases,
    ConsultingTickets,
    AIProposals,
    AgentAuditLogs,
  } = this.entities;

  this.on("askCopilot", async (req) => {
    const question = (req.data.question || "Welche kritischen SAP-Engpässe erfordern heute Berater-Freigabe?").trim();
    const clientCode = req.data.clientCode || "ALL";
    return executeSapCopilot(
      { PurchaseOrders, WarehouseStocks, MeterToCashCases, ConsultingTickets, AIProposals, AgentAuditLogs },
      question,
      clientCode
    );
  });

  this.on("approveProposal", async (req) => {
    const { proposalID, reviewer } = req.data;
    const actor = (reviewer || "SAP-Berater (O. Yakin)").trim();

    const proposal = await SELECT.one.from(AIProposals).where({ ID: proposalID });
    if (!proposal) {
      return req.error(404, `Vorschlag ${proposalID} nicht gefunden.`);
    }
    if (proposal.status !== "PENDING_APPROVAL") {
      return { ok: false, message: `Vorschlag hat bereits Status ${proposal.status}.`, status: proposal.status };
    }

    // Execute approved business action transactionally in CAP DB
    if (proposal.actionType === "APPROVE_PO") {
      await UPDATE(PurchaseOrders)
        .set({ approvalStatus: "APPROVED", criticality: 3, notes: `Freigegeben durch ${actor} via AI Copilot` })
        .where({ poNumber: proposal.targetKey });
    } else if (proposal.actionType === "REPLENISH_STOCK") {
      const stock = await SELECT.one.from(WarehouseStocks).where({ materialId: proposal.targetKey });
      if (stock) {
        await UPDATE(WarehouseStocks)
          .set({
            availableQty: Number(stock.availableQty) + Number(stock.reorderQty),
            stockStatus: "REORDERED",
            criticality: 3,
          })
          .where({ materialId: proposal.targetKey });
      }
    } else if (proposal.actionType === "REQUEST_CHECK_READING") {
      await UPDATE(MeterToCashCases)
        .set({
          status: "CHECK_READING",
          processStep: "PLAUSIBILITY",
          recommendedAction: `Kontrollablesung / Schätzung (EL28) beauftragt durch ${actor}`,
          criticality: 2,
        })
        .where({ caseId: proposal.targetKey });
    } else if (proposal.actionType === "OPEN_MAKO_CLARIFICATION") {
      await UPDATE(MeterToCashCases)
        .set({
          status: "MAKO_SENT",
          processStep: "MAKO_CLARIFICATION",
          recommendedAction: `UTILMD-Klärfall (BPEM/EMMA) an Netzbetreiber gesendet durch ${actor}`,
          criticality: 2,
        })
        .where({ caseId: proposal.targetKey });
    } else if (proposal.actionType === "VERIFY_METER_SWAP" || proposal.actionType === "RELEASE_ISU_BLOCK") {
      await UPDATE(MeterToCashCases)
        .set({
          status: "RELEASED",
          processStep: "BILLING_READY",
          recommendedAction: `Freigegeben zur Abrechnung (ERCH/INVOIC) durch ${actor}`,
          criticality: 3,
        })
        .where({ caseId: proposal.targetKey });
    } else if (proposal.actionType === "ESCALATE_TICKET") {
      await UPDATE(ConsultingTickets)
        .set({ status: "ESCALATED", slaBreachRisk: false, criticality: 2 })
        .where({ ticketId: proposal.targetKey });
    }

    await UPDATE(AIProposals)
      .set({
        status: "APPROVED",
        reviewedBy: actor,
        reviewNote: "Human-in-the-Loop Freigabe erteilt & im SAP CAP Backend gebucht",
        criticality: 3,
      })
      .where({ ID: proposalID });

    return {
      ok: true,
      message: `Aktion „${proposal.title}“ erfolgreich durch ${actor} gebucht.`,
      status: "APPROVED",
    };
  });

  this.on("rejectProposal", async (req) => {
    const { proposalID, reviewer, reason } = req.data;
    const actor = (reviewer || "SAP-Berater (O. Yakin)").trim();
    const proposal = await SELECT.one.from(AIProposals).where({ ID: proposalID });
    if (!proposal) {
      return req.error(404, `Vorschlag ${proposalID} nicht gefunden.`);
    }
    await UPDATE(AIProposals)
      .set({
        status: "REJECTED",
        reviewedBy: actor,
        reviewNote: (reason || "Abgelehnt durch Berater").slice(0, 240),
        criticality: 0,
      })
      .where({ ID: proposalID });

    return { ok: true, message: `Vorschlag abgelehnt (${actor}).`, status: "REJECTED" };
  });

  this.on("resetDemoData", async () => {
    await UPDATE(PurchaseOrders)
      .set({ approvalStatus: "PENDING", criticality: 1, notes: "Dringende Freigabe für Hochregallager Dortmund erforderlich" })
      .where({ poNumber: "4500018410" });
    await UPDATE(PurchaseOrders)
      .set({ approvalStatus: "PENDING", criticality: 1, notes: "Rollout-Verzug im Netzgebiet Essen" })
      .where({ poNumber: "4500018415" });
    await UPDATE(PurchaseOrders)
      .set({ approvalStatus: "PENDING", criticality: 1, notes: "Freigabe durch Einkaufsleitung ausstehend" })
      .where({ poNumber: "4500018427" });
    await UPDATE(PurchaseOrders)
      .set({ approvalStatus: "PENDING", criticality: 2, notes: "Lieferant meldet Engpass bei Leistungshalbleitern" })
      .where({ poNumber: "4500018412" });
    await UPDATE(WarehouseStocks).set({ availableQty: 4, stockStatus: "CRITICAL", criticality: 1 }).where({ materialId: "MAT-10042" });
    await UPDATE(WarehouseStocks).set({ availableQty: 9, stockStatus: "CRITICAL", criticality: 1 }).where({ materialId: "MAT-10088" });
    await UPDATE(WarehouseStocks).set({ availableQty: 18, stockStatus: "CRITICAL", criticality: 1 }).where({ materialId: "MAT-20310" });
    await UPDATE(WarehouseStocks).set({ availableQty: 6, stockStatus: "LOW", criticality: 2 }).where({ materialId: "MAT-30115" });
    await UPDATE(MeterToCashCases)
      .set({
        status: "BLOCKED",
        processStep: "PLAUSIBILITY",
        recommendedAction: "Kontrollablesung / Schätzung (EL28) – NICHT blind freigeben",
        criticality: 1,
      })
      .where({ caseId: "ISU-2026-901" });
    await UPDATE(MeterToCashCases)
      .set({
        status: "BLOCKED",
        processStep: "MAKO_CLARIFICATION",
        recommendedAction: "UTILMD-Klärfall (BPEM/EMMA) mit Frist <24h an Netzbetreiber senden",
        criticality: 1,
      })
      .where({ caseId: "ISU-2026-909" });
    await UPDATE(MeterToCashCases)
      .set({
        status: "BLOCKED",
        processStep: "METER_SWAP",
        recommendedAction: "Geräte-Stammdaten (EG31) prüfen & nach Plausibilität freigeben",
        criticality: 2,
      })
      .where({ caseId: "ISU-2026-904" });
    await UPDATE(MeterToCashCases)
      .set({
        status: "BLOCKED",
        processStep: "PLAUSIBILITY",
        recommendedAction: "Verbrauch plausibel – Freigabe zur Abrechnung (ERCH) empfohlen",
        criticality: 2,
      })
      .where({ caseId: "ISU-2026-915" });
    await UPDATE(ConsultingTickets)
      .set({ status: "OPEN", slaBreachRisk: true, criticality: 1 })
      .where({ ticketId: { in: ["INC-8841", "INC-8844"] } });
    await DELETE.from(AIProposals);

    return { ok: true, message: "Demo-Daten wurden sauber auf den Ausgangszustand zurückgesetzt.", status: "RESET" };
  });

  this.on("getDashboardKpis", async (req) => {
    const scope = req.data.clientCode && req.data.clientCode !== "ALL" ? req.data.clientCode : "ALL";
    const whereClient = scope === "ALL" ? {} : { client_code: scope };
    const whereProposal = scope === "ALL" ? { status: "PENDING_APPROVAL" } : { status: "PENDING_APPROVAL", clientCode: scope };

    const [clients, delayedOrders, criticalStocks, blockedIsu, slaTickets, pendingProps, audits] = await Promise.all([
      SELECT.from(Clients),
      SELECT.from(PurchaseOrders).where({ ...whereClient, approvalStatus: "PENDING" }),
      SELECT.from(WarehouseStocks).where({ ...whereClient, stockStatus: { in: ["CRITICAL", "LOW"] } }),
      SELECT.from(MeterToCashCases).where({ ...whereClient, status: "BLOCKED" }),
      SELECT.from(ConsultingTickets).where({ ...whereClient, slaBreachRisk: true }),
      SELECT.from(AIProposals).where(whereProposal),
      SELECT.from(AgentAuditLogs),
    ]);

    return {
      totalClients: clients.length,
      delayedOrdersCount: delayedOrders.length,
      delayedOrdersValueEur: Number(
        delayedOrders.reduce((s, r) => s + Number(r.netValueEur || 0), 0).toFixed(2)
      ),
      criticalStocksCount: criticalStocks.length,
      blockedIsuCount: blockedIsu.length,
      blockedIsuValueEur: Number(
        blockedIsu.reduce((s, r) => s + Number(r.blockedAmount || 0), 0).toFixed(2)
      ),
      slaRiskTicketsCount: slaTickets.length,
      pendingProposalsCount: pendingProps.length,
      totalAgentRuns: audits.length,
    };
  });
});
