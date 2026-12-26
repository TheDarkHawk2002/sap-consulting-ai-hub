using { sap.consulting.ai as db } from '../db/schema';

@path: '/odata/v4/consulting'
service ConsultingService {
  // Clean-Core Governance: Entities are strictly @readonly over OData V4.
  // State changes are ONLY permitted through audited Human-in-the-Loop actions below.
  @readonly entity Clients           as projection on db.Clients;
  @readonly entity PurchaseOrders    as projection on db.PurchaseOrders;
  @readonly entity WarehouseStocks   as projection on db.WarehouseStocks;
  @readonly entity MeterToCashCases  as projection on db.MeterToCashCases;
  @readonly entity ConsultingTickets as projection on db.ConsultingTickets;
  @readonly entity AIProposals       as projection on db.AIProposals;
  @readonly entity AgentAuditLogs    as projection on db.AgentAuditLogs;

  type ToolTraceItem {
    step          : Integer;
    toolName      : String;
    odataEntity   : String;
    durationMs    : Integer;
    recordsFound  : Integer;
    preview       : String;
  }

  type ProposalSummary {
    ID              : UUID;
    targetEntity    : String;
    targetKey       : String;
    actionType      : String;
    title           : String;
    rationale       : String;
    estimatedImpact : String;
    status          : String;
  }

  type CopilotResponse {
    auditId          : UUID;
    mode             : String;
    detectedIntent   : String;
    question         : String;
    clientScope      : String;
    summary          : String;
    findings         : array of String;
    consultantDraft  : String;
    proposals        : array of ProposalSummary;
    toolTrace        : array of ToolTraceItem;
    latencyMs        : Integer;
    governance       : String;
  }

  type DashboardKpis {
    totalClients           : Integer;
    delayedOrdersCount     : Integer;
    delayedOrdersValueEur  : Decimal(12, 2);
    criticalStocksCount    : Integer;
    blockedIsuCount        : Integer;
    blockedIsuValueEur     : Decimal(12, 2);
    slaRiskTicketsCount    : Integer;
    pendingProposalsCount  : Integer;
    totalAgentRuns         : Integer;
  }

  type ActionResult {
    ok      : Boolean;
    message : String;
    status  : String;
  }

  /** Read-Only Tool-Calling SAP Consulting AI Copilot (erstellt Human-in-the-Loop Vorschläge) */
  action askCopilot(question : String, clientCode : String) returns CopilotResponse;

  /** Human-in-the-Loop Freigabe: Bucht genehmigten KI-Vorschlag transaktional im CAP-Backend */
  action approveProposal(proposalID : UUID, reviewer : String) returns ActionResult;

  /** Human-in-the-Loop Ablehnung mit Audit-Begründung */
  action rejectProposal(proposalID : UUID, reviewer : String, reason : String) returns ActionResult;

  /** Demo-Daten für Live-Interviews sauber zurücksetzen */
  action resetDemoData() returns ActionResult;

  /** Live-Aggregierte KPIs für das SAP Fiori Launchpad */
  function getDashboardKpis(clientCode : String) returns DashboardKpis;
}
