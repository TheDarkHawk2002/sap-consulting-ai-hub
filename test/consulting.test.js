const test = require("node:test");
const assert = require("node:assert/strict");
const cds = require("@sap/cds");

const { GET, POST } = cds.test(__dirname + "/..");

test("1. OData V4 $metadata and seeded SAP entities are accessible", async () => {
  const meta = await GET("/odata/v4/consulting/$metadata");
  assert.equal(meta.status, 200);
  assert.match(String(meta.data), /PurchaseOrders/);
  assert.match(String(meta.data), /MeterToCashCases/);

  const orders = await GET("/odata/v4/consulting/PurchaseOrders");
  assert.equal(orders.status, 200);
  assert.ok(orders.data.value.length >= 6);
});

test("2. Dashboard KPIs aggregate live MM, EWM, IS-U and SLA metrics", async () => {
  const res = await GET("/odata/v4/consulting/getDashboardKpis(clientCode='ALL')");
  assert.equal(res.status, 200);
  assert.equal(res.data.totalClients, 3);
  assert.ok(res.data.delayedOrdersCount >= 4);
  assert.ok(res.data.criticalStocksCount >= 3);
  assert.ok(res.data.blockedIsuCount >= 3);
});

test("3. Read-Only SAP AI Copilot executes all 5 CDS tools without blind writes", async () => {
  const before = await GET("/odata/v4/consulting/PurchaseOrders('4500018415')");
  assert.equal(before.data.approvalStatus, "PENDING");

  const copilot = await POST("/odata/v4/consulting/askCopilot", {
    question: "Welche kritischen Engpässe erfordern heute Berater-Freigabe?",
    clientCode: "ALL",
  });
  assert.equal(copilot.status, 200);
  assert.equal(copilot.data.mode, "local_sap_agent");
  assert.equal(copilot.data.toolTrace.length, 5);
  assert.ok(copilot.data.proposals.length >= 3);

  // Governance check: PO MUST still be PENDING until a human consultant approves!
  const afterAgent = await GET("/odata/v4/consulting/PurchaseOrders('4500018415')");
  assert.equal(afterAgent.data.approvalStatus, "PENDING");

  // Audit log must have recorded the run
  const audits = await GET("/odata/v4/consulting/AgentAuditLogs");
  assert.ok(audits.data.value.length >= 1);
});

test("4. Human-in-the-Loop approveProposal executes the SAP transaction & logs reviewer", async () => {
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

test("5. Human-in-the-Loop rejectProposal marks proposal REJECTED without mutating SAP data", async () => {
  const props = await GET("/odata/v4/consulting/AIProposals?$filter=actionType eq 'RELEASE_ISU_BLOCK'");
  assert.ok(props.data.value.length >= 1);
  const prop = props.data.value[0];

  const rej = await POST("/odata/v4/consulting/rejectProposal", {
    proposalID: prop.ID,
    reviewer: "Okan Yakin",
    reason: "Rücksprache mit Fachbereich erforderlich",
  });
  assert.equal(rej.status, 200);
  assert.equal(rej.data.status, "REJECTED");

  const isu = await GET(`/odata/v4/consulting/MeterToCashCases('${prop.targetKey}')`);
  assert.equal(isu.data.status, "BLOCKED");
});

test("6. Health endpoint & resetDemoData work cleanly", async () => {
  const health = await GET("/health");
  assert.equal(health.status, 200);
  assert.equal(health.data.status, "ok");

  const reset = await POST("/odata/v4/consulting/resetDemoData", {});
  assert.equal(reset.status, 200);
  assert.equal(reset.data.status, "RESET");
});
