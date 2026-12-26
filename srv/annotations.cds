using ConsultingService as service from './consulting-service';

annotate service.PurchaseOrders with @(
  UI.HeaderInfo: {
    TypeName      : 'MM Bestellung',
    TypeNamePlural: 'SAP MM Bestellungen',
    Title         : { Value: poNumber },
    Description   : { Value: vendorName }
  },
  UI.SelectionFields: [ client_code, approvalStatus, plant ],
  UI.LineItem: [
    { Value: poNumber,       Label: 'Bestellnr. (EKKO)' },
    { Value: client_code,    Label: 'Kunde' },
    { Value: vendorName,     Label: 'Lieferant' },
    { Value: plant,          Label: 'Werk' },
    { Value: netValueEur,    Label: 'Nettowert (EUR)' },
    { Value: delayDays,      Label: 'Verzug (Tage)', Criticality: criticality },
    { Value: approvalStatus, Label: 'Freigabestatus', Criticality: criticality }
  ]
);

annotate service.WarehouseStocks with @(
  UI.HeaderInfo: {
    TypeName      : 'EWM Bestand',
    TypeNamePlural: 'SAP EWM Lagerbestände',
    Title         : { Value: materialId },
    Description   : { Value: materialName }
  },
  UI.SelectionFields: [ client_code, stockStatus, plant ],
  UI.LineItem: [
    { Value: materialId,      Label: 'Materialnr.' },
    { Value: materialName,    Label: 'Material' },
    { Value: plant,           Label: 'Werk' },
    { Value: storageLocation, Label: 'Lagerort' },
    { Value: availableQty,    Label: 'Bestand' },
    { Value: safetyStock,     Label: 'Sicherheitsbestand' },
    { Value: stockStatus,     Label: 'Status', Criticality: criticality }
  ]
);

annotate service.MeterToCashCases with @(
  UI.HeaderInfo: {
    TypeName      : 'IS-U BPEM-Fall',
    TypeNamePlural: 'SAP IS-U Meter-to-Cash & BPEM',
    Title         : { Value: caseId },
    Description   : { Value: issueType }
  },
  UI.SelectionFields: [ bpemCategory, status, processStep ],
  UI.LineItem: [
    { Value: caseId,            Label: 'Fall-ID' },
    { Value: meteringPoint,     Label: 'MaLo' },
    { Value: bpemCategory,      Label: 'BPEM-Typ' },
    { Value: deviationPct,      Label: 'Abw. Vorjahr (%)' },
    { Value: makoDeadlineHours, Label: 'MaKo-Frist (h)', Criticality: criticality },
    { Value: blockedAmount,     Label: 'Blockiert (EUR)' },
    { Value: status,            Label: 'Status', Criticality: criticality }
  ]
);

annotate service.ConsultingTickets with @(
  UI.HeaderInfo: {
    TypeName      : 'Consulting-Ticket',
    TypeNamePlural: 'SAP Consulting Delivery Tickets',
    Title         : { Value: ticketId },
    Description   : { Value: title }
  },
  UI.LineItem: [
    { Value: ticketId,   Label: 'Ticket-ID' },
    { Value: sapModule,  Label: 'SAP-Modul' },
    { Value: title,      Label: 'Thema' },
    { Value: priority,   Label: 'Prio', Criticality: criticality },
    { Value: consultant, Label: 'Berater' },
    { Value: status,     Label: 'Status', Criticality: criticality }
  ]
);
