const test = require("node:test");
const assert = require("node:assert/strict");
const cds = require("@sap/cds");

const { GET, POST, PATCH, DELETE } = cds.test(__dirname + "/..");

test("1. OData V4 $metadata and enriched SAP IS-U / MM entities are accessible", async () => {
  const meta = await GET("/odata/v4/consulting/$metadata");
  assert.equal(meta.status, 200);
  assert.match(String(meta.data), /PurchaseOrders/);
  assert.match(String(meta.data), /MeterToCashCases/);
  assert.match(String(meta.data), /bpemCategory/);
  assert.match(String(meta.data), /makoDeadlineHours/);

  const isu = await GET("/odata/v4/consulting/MeterToCashCases('ISU-2026-901')");
  assert.equal(isu.status, 200);
  assert.equal(isu.data.bpemCategory, "PLAUSIBILITY_JUMP");
  assert.ok(Number(isu.data.deviationPct) > 200);
});

test("2. Dashboard KPIs aggregate live MM, EWM, IS-U and SLA metrics", async () => {
  const res = await GET("/odata/v4/consulting/getDashboardKpis(clientCode='ALL')");
  assert.equal(res.status, 200);
  assert.equal(res.data.totalClients, 3);
  assert.ok(res.data.delayedOrdersCount >= 4);
  assert.ok(res.data.criticalStocksCount >= 3);
  assert.equal(res.data.blockedIsuCount, 4);
});

test("3. OVERVIEW Copilot executes all 5 read-only CDS tools without blind writes + generates consultantDraft", async () => {
  const before = await GET("/odata/v4/consulting/PurchaseOrders('4500018415')");
  assert.equal(before.data.approvalStatus, "PENDING");

  const copilot = await POST("/odata/v4/consulting/askCopilot", {
    question: "Welche kritischen SAP-Engpässe erfordern heute Berater-Freigabe?",
    clientCode: "ALL",
  });
  assert.equal(copilot.status, 200);
  assert.equal(copilot.data.mode, "local_sap_agent");
  assert.equal(copilot.data.detectedIntent, "OVERVIEW");
  assert.equal(copilot.data.toolTrace.length, 5);
  assert.ok(copilot.data.proposals.length >= 4);
  assert.match(copilot.data.consultantDraft, /Betreff: SAP Status-Update/);

  // Governance check: PO MUST still be PENDING until a human consultant approves!
  const afterAgent = await GET("/odata/v4/consulting/PurchaseOrders('4500018415')");
  assert.equal(afterAgent.data.approvalStatus, "PENDING");
});

test("4. TC-01 (ISU-2026-901, +218% jump): DOC_LOOKUP proposes REQUEST_CHECK_READING (NEVER blind release!)", async () => {
  const copilot = await POST("/odata/v4/consulting/askCopilot", {
    question: "Warum ist ISU-2026-901 gesperrt und was soll ich tun?",
    clientCode: "ALL",
  });
  assert.equal(copilot.status, 200);
  assert.equal(copilot.data.detectedIntent, "DOC_LOOKUP");
  // Focused tool routing: only lookup_isu_bpem_case + governance evaluation (2 tools, not 5)
  assert.equal(copilot.data.toolTrace.length, 2);
  assert.equal(copilot.data.toolTrace[0].toolName, "lookup_isu_bpem_case");

  const prop = copilot.data.proposals.find((p) => p.targetKey === "ISU-2026-901");
  assert.ok(prop, "Proposal for ISU-2026-901 must exist");
  assert.equal(prop.actionType, "REQUEST_CHECK_READING");

  const approve = await POST("/odata/v4/consulting/approveProposal", {
    proposalID: prop.ID,
    reviewer: "Okan Yakin",
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.data.status, "APPROVED");

  const updated = await GET("/odata/v4/consulting/MeterToCashCases('ISU-2026-901')");
  assert.equal(updated.data.status, "CHECK_READING");
});

test("5. TC-02 (ISU-2026-909, 14h MaKo deadline): proposes OPEN_MAKO_CLARIFICATION and transitions to MAKO_SENT", async () => {
  const copilot = await POST("/odata/v4/consulting/askCopilot", {
    question: "Prüfe den MaKo-Fall ISU-2026-909",
    clientCode: "ALL",
  });
  assert.equal(copilot.status, 200);
  assert.equal(copilot.data.detectedIntent, "DOC_LOOKUP");

  const prop = copilot.data.proposals.find((p) => p.targetKey === "ISU-2026-909");
  assert.ok(prop);
  assert.equal(prop.actionType, "OPEN_MAKO_CLARIFICATION");

  const approve = await POST("/odata/v4/consulting/approveProposal", {
    proposalID: prop.ID,
    reviewer: "Okan Yakin",
  });
  assert.equal(approve.status, 200);

  const updated = await GET("/odata/v4/consulting/MeterToCashCases('ISU-2026-909')");
  assert.equal(updated.data.status, "MAKO_SENT");
});

test("6. TC-03 (ISU-2026-915, +8.4% plausible): proposes RELEASE_ISU_BLOCK and transitions to RELEASED / BILLING_READY", async () => {
  const copilot = await POST("/odata/v4/consulting/askCopilot", {
    question: "Kann ich ISU-2026-915 zur Abrechnung freigeben?",
    clientCode: "ALL",
  });
  assert.equal(copilot.status, 200);
  assert.equal(copilot.data.detectedIntent, "DOC_LOOKUP");

  const prop = copilot.data.proposals.find((p) => p.targetKey === "ISU-2026-915");
  assert.ok(prop);
  assert.equal(prop.actionType, "RELEASE_ISU_BLOCK");

  const approve = await POST("/odata/v4/consulting/approveProposal", {
    proposalID: prop.ID,
    reviewer: "Okan Yakin",
  });
  assert.equal(approve.status, 200);

  const updated = await GET("/odata/v4/consulting/MeterToCashCases('ISU-2026-915')");
  assert.equal(updated.data.status, "RELEASED");
  assert.equal(updated.data.processStep, "BILLING_READY");
});

test("7. Human-in-the-Loop approveProposal executes MM PurchaseOrder approval & logs reviewer", async () => {
  const props = await GET("/odata/v4/consulting/AIProposals?$filter=actionType eq 'APPROVE_PO'");
  assert.ok(props.data.value.length >= 1);
  const prop = props.data.value[0];

  const approve = await POST("/odata/v4/consulting/approveProposal", {
    proposalID: prop.ID,
    reviewer: "Okan Yakin",
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.data.ok, true);
  assert.equal(approve.data.status, "APPROVED");

  const updatedPo = await GET(`/odata/v4/consulting/PurchaseOrders('${prop.targetKey}')`);
  assert.equal(updatedPo.data.approvalStatus, "APPROVED");
});

test("8. TC-06 rejectProposal marks proposal REJECTED without mutating underlying SAP data", async () => {
  const copilot = await POST("/odata/v4/consulting/askCopilot", {
    question: "Prüfe ISU-2026-904 Gerätewechsel",
    clientCode: "ALL",
  });
  const prop = copilot.data.proposals.find((p) => p.targetKey === "ISU-2026-904");
  assert.ok(prop);
  assert.equal(prop.actionType, "VERIFY_METER_SWAP");

  const rej = await POST("/odata/v4/consulting/rejectProposal", {
    proposalID: prop.ID,
    reviewer: "Okan Yakin",
    reason: "Rücksprache mit Fachbereich erforderlich",
  });
  assert.equal(rej.status, 200);
  assert.equal(rej.data.status, "REJECTED");

  const isu = await GET("/odata/v4/consulting/MeterToCashCases('ISU-2026-904')");
  assert.equal(isu.data.status, "BLOCKED");
});

test("9. Health endpoint & resetDemoData cleanly restore initial SAP state & recommendedAction", async () => {
  const health = await GET("/health");
  assert.equal(health.status, 200);
  assert.equal(health.data.status, "ok");

  const reset = await POST("/odata/v4/consulting/resetDemoData", {});
  assert.equal(reset.status, 200);
  assert.equal(reset.data.status, "RESET");

  const isu901 = await GET("/odata/v4/consulting/MeterToCashCases('ISU-2026-901')");
  assert.equal(isu901.data.status, "BLOCKED");
  assert.match(isu901.data.recommendedAction, /NICHT blind freigeben/);
});

test("10. TC-07 Clean-Core Governance: @readonly blocks direct OData PATCH & DELETE (HTTP 405)", async () => {
  await assert.rejects(
    () => PATCH("/odata/v4/consulting/PurchaseOrders('4500018415')", { approvalStatus: "APPROVED" }),
    (err) => err?.response?.status === 405 || err?.status === 405
  );
  await assert.rejects(
    () => DELETE("/odata/v4/consulting/MeterToCashCases('ISU-2026-901')"),
    (err) => err?.response?.status === 405 || err?.status === 405
  );
});

test("11. Multi-tenant isolation & 0-IS-U-case edge case (RUHRLOG has no IS-U cases or RHEINEN proposals)", async () => {
  // Create a RHEINEN IS-U proposal first
  await POST("/odata/v4/consulting/askCopilot", {
    question: "Warum ist ISU-2026-901 gesperrt?",
    clientCode: "RHEINEN",
  });

  // RUHRLOG KPIs must stay strictly isolated from RHEINEN proposals & IS-U blocks
  const ruhrKpis = await GET("/odata/v4/consulting/getDashboardKpis(clientCode='RUHRLOG')");
  assert.equal(ruhrKpis.status, 200);
  assert.equal(ruhrKpis.data.blockedIsuCount, 0);
  assert.equal(ruhrKpis.data.pendingProposalsCount, 0);

  // Asking IS-U question scoped to RUHRLOG must produce clean 0-case copy (no broken '0 Fall (–)' text)
  const emptyIsu = await POST("/odata/v4/consulting/askCopilot", {
    question: "Welche IS-U Meter-to-Cash BPEM-Fälle sind offen?",
    clientCode: "RUHRLOG",
  });
  assert.equal(emptyIsu.status, 200);
  assert.equal(emptyIsu.data.detectedIntent, "ISU_M2C");
  assert.match(emptyIsu.data.summary, /Keine offenen blockierten BPEM-Fälle/);

  await POST("/odata/v4/consulting/resetDemoData", {});
});
