namespace sap.consulting.ai;

using { cuid, managed } from '@sap/cds/common';

/**
 * Beratungskunden (z. B. Logistik, Energie/IS-U, Industrie)
 */
entity Clients : managed {
  key code        : String(12);
      name        : String(120) not null;
      industry    : String(60)  not null;
      sapSystem   : String(40)  not null; // z. B. S/4HANA 2023 Cloud / IS-U
      region      : String(40);
      slaHours    : Integer default 24;
      orders      : Association to many PurchaseOrders on orders.client = $self;
      stocks      : Association to many WarehouseStocks on stocks.client = $self;
      meterCases  : Association to many MeterToCashCases on meterCases.client = $self;
      tickets     : Association to many ConsultingTickets on tickets.client = $self;
}

/**
 * SAP MM Bestellungen (EKKO/EKPO-inspiriert)
 */
entity PurchaseOrders : managed {
  key poNumber        : String(20);
      client          : Association to Clients not null;
      vendorName      : String(100) not null;
      plant           : String(10)  not null; // Werk z. B. DE01
      materialGroup   : String(60)  not null;
      netValueEur     : Decimal(12, 2) not null;
      currency        : String(3) default 'EUR';
      deliveryDate    : Date not null;
      delayDays       : Integer default 0;
      approvalStatus  : String(20) default 'PENDING'; // PENDING | APPROVED | ESCALATED
      criticality     : Integer default 0; // SAP Fiori Semantic: 1=Red, 2=Orange, 3=Green
      notes           : String(300);
}

/**
 * SAP EWM / MM Lagerbestände (MARD-inspiriert)
 */
entity WarehouseStocks : managed {
  key materialId       : String(20);
      client           : Association to Clients not null;
      materialName     : String(120) not null;
      plant            : String(10)  not null;
      storageLocation  : String(10)  not null; // z. B. EWM1
      availableQty     : Integer not null;
      safetyStock      : Integer not null;
      reorderQty       : Integer not null;
      unit             : String(10) default 'ST';
      stockStatus      : String(20) default 'OK'; // CRITICAL | LOW | REORDERED | OK
      criticality      : Integer default 3;
}

/**
 * SAP S/4HANA Utilities / IS-U Meter-to-Cash & BPEM Fälle (Energiewirtschaft)
 * Abbildet die reale Kette: MeLo/MaLo -> MSCONS Ablesung -> Plausibilisierung (EL28) -> BPEM (EMMA) -> ERCH -> INVOIC -> FI-CA
 */
entity MeterToCashCases : managed {
  key caseId            : String(20);
      client            : Association to Clients not null;
      meteringPoint     : String(36)  not null; // MaLo (Marktlokation)
      meloId            : String(36)  not null; // MeLo (Messlokation)
      customerSegment   : String(40)  not null; // Gewerbe / Industrie / Haushalt
      processStep       : String(30)  not null; // PLAUSIBILITY | MAKO_CLARIFICATION | METER_SWAP | BILLING_READY | INVOICED
      bpemCategory      : String(40)  not null; // PLAUSIBILITY_JUMP | UTILMD_CONFLICT | METER_SWAP_PENDING | NONE
      issueType         : String(90)  not null;
      prevYearKwh       : Integer     default 0;
      currentReadingKwh : Integer     default 0;
      deviationPct      : Decimal(6, 1) default 0;
      makoDeadlineHours : Integer     default 72; // Verbleibende BNetzA/MaKo-Frist in Stunden
      blockedAmount     : Decimal(12, 2) not null;
      daysBlocked       : Integer default 0;
      status            : String(24) default 'BLOCKED'; // BLOCKED | CHECK_READING | MAKO_SENT | RELEASED
      recommendedAction : String(120);
      criticality       : Integer default 1;
}

/**
 * SAP Consulting Delivery & AMS Tickets (ITSM / Change Requests)
 */
entity ConsultingTickets : managed {
  key ticketId      : String(20);
      client        : Association to Clients not null;
      sapModule     : String(20)  not null; // MM | EWM | SD | IS-U | FI-CO | BTP
      title         : String(160) not null;
      priority      : String(4)   not null; // P1 | P2 | P3
      consultant    : String(80);
      ageHours      : Integer default 0;
      slaBreachRisk : Boolean default false;
      status        : String(20) default 'OPEN'; // OPEN | IN_PROGRESS | ESCALATED | RESOLVED
      criticality   : Integer default 2;
}

/**
 * Human-in-the-Loop KI-Handlungsvorschläge (Governance: Agent schreibt nie blind!)
 */
entity AIProposals : cuid, managed {
  clientCode      : String(12);
  targetEntity    : String(40)  not null; // PurchaseOrders | WarehouseStocks | MeterToCashCases | ConsultingTickets
  targetKey       : String(30)  not null;
  actionType      : String(40)  not null; // APPROVE_PO | REPLENISH_STOCK | REQUEST_CHECK_READING | OPEN_MAKO_CLARIFICATION | VERIFY_METER_SWAP | RELEASE_ISU_BLOCK | ESCALATE_TICKET
  title           : String(160) not null;
  rationale       : String(500) not null;
  estimatedImpact : String(120);
  status          : String(24) default 'PENDING_APPROVAL'; // PENDING_APPROVAL | APPROVED | REJECTED
  reviewedBy      : String(80);
  reviewNote      : String(240);
  criticality     : Integer default 2;
}

/**
 * Revisionssicheres KI-Agenten Audit-Log (EU AI Act & Clean-Core Governance)
 */
entity AgentAuditLogs : cuid, managed {
  question        : String(400) not null;
  clientScope     : String(48) default 'ALL';
  mode            : String(30) not null; // local_sap_agent | openai_sap_agent
  latencyMs       : Integer not null;
  toolsExecuted   : Integer not null;
  proposalsCount  : Integer default 0;
  summary         : String(1200);
  toolTraceJson   : LargeString;
}
