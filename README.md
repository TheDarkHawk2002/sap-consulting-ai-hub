# SAP Consulting AI Hub

**Clean-Core SAP BTP Side-by-Side Extension (`SAP CAP` + `OData V4` + `SAP Fiori Horizon UI` + `Governed Tool-Calling AI Copilot`) für SAP-Beratungsunternehmen (S/4HANA MM, EWM, IS-U Meter-to-Cash & Consulting Delivery).**

Dieses Projekt zeigt praxisnah, wie ein SAP-Beratungshaus KI-Agenten nach **SAP Clean-Core-Prinzipien** (ohne Modifikation des ERP-Kerns) in bestehende S/4HANA-Geschäftsprozesse integriert: **strikt Read-Only Tool-Calling**, **Human-in-the-Loop Freigabe (4-Augen-Prinzip)** vor jeder Schreibbuchung und ein **revisionssicheres Audit-Log**.

---

## Was die Anwendung zeigt

### 1. SAP Fiori Horizon Cockpit (Mandanten- & SLA-Übersicht)
Live-KPIs direkt über OData V4 (`getDashboardKpis`) für drei realistische Beratungskunden (**RuhrLogistik GmbH** – EWM/MM, **RheinEnergie Versorger AG** – S/4HANA Utilities / IS-U, **Westfalen Industriewerke** – MM/SD) mit Mandanten-Filter und SLA-Ticket-Monitoring.

![SAP Fiori Cockpit](docs/screenshots/01_sap_cockpit.png)

### 2. Governed SAP KI-Copilot (Joule-Stil) mit 5 Read-Only CDS-Tools & Human-in-the-Loop
Der KI-Agent rät keine Belegnummern, sondern führt **5 geprüfte Read-Only CDS-Tools** gegen die SAP-CAP-Datenbank aus:
1. `query_mm_delayed_orders` — offene/verspätete SAP-MM-Bestellungen (`EKKO`/`EKPO`)
2. `query_ewm_stock_bottlenecks` — kritische SAP-EWM-Lagerbestände unter Sicherheitsbestand (`MARD`)
3. `query_isu_billing_blocks` — blockierte SAP-IS-U *Meter-to-Cash*-Abrechnungen (Plausibilitätsfehler / MaKo)
4. `query_consulting_sla_risks` — P1/P2-Consulting-Tickets mit akutem SLA-Verletzungsrisiko
5. `evaluate_governance_proposals` — erzeugt **Human-in-the-Loop Handlungsvorschläge (`AIProposals`)**

**Wichtig (Governance):** Der Agent darf **niemals blind buchen**. Erst nach explizitem Klick eines Beraters auf **„Freigeben & in SAP buchen“** (`approveProposal`) wird die Buchung transaktional im CAP-Backend ausgeführt und im Audit-Log protokolliert. Läuft kostenlos im deterministischen `local_sap_agent`-Modus oder optional mit `OPENAI_API_KEY`.

![SAP KI-Copilot mit Tool-Trace und Freigabe](docs/screenshots/02_sap_ai_copilot_trace.png)

### 3. Live S/4HANA Geschäftsprozesse (OData V4)
Alle Tabellen (`PurchaseOrders`, `WarehouseStocks`, `MeterToCashCases`, `ConsultingTickets`) werden direkt über `/odata/v4/consulting/...` mit echten **SAP Fiori Elements Annotations** (`@UI.LineItem`, `@UI.SelectionFields`, `@UI.HeaderInfo` in [`srv/annotations.cds`](srv/annotations.cds)) bereitgestellt.

![S/4HANA OData V4 Prozesse](docs/screenshots/03_s4hana_odata_processes.png)

### 4. Clean Core, SAP BTP `mta.yaml` & ABAP Cloud / RAP Referenz
Zeigt die entkoppelte Side-by-Side-Architektur auf SAP BTP ([`mta.yaml`](mta.yaml)) inklusive des dazugehörigen **ABAP Cloud / RAP Äquivalents** ([`abap-reference/ZI_PurchaseOrder_AI.ddls.asddls`](abap-reference/ZI_PurchaseOrder_AI.ddls.asddls) & [`ZI_PurchaseOrder_AI.bdef`](abap-reference/ZI_PurchaseOrder_AI.bdef)) für On-Stack-Erweiterungen.

![Clean Core und ABAP RAP Referenz](docs/screenshots/04_clean_core_abap_rap.png)

---

## Tech-Stack
- **SAP Framework:** SAP Cloud Application Programming Model (`@sap/cds`), CDS-Datenmodell (`db/schema.cds`), OData V4, Fiori Elements Annotations (`srv/annotations.cds`), SAP BTP `mta.yaml`
- **KI-Engineering & Governance:** Read-Only Tool-Calling Agent (`srv/agent/sapAgent.js`), Human-in-the-Loop `AIProposals`, EU-AI-Act-/Consulting-Audit-Log (`AgentAuditLogs`)
- **ABAP / S/4HANA Brücke:** ABAP Cloud CDS View Entity + RAP Behavior Definition (`abap-reference/`)
- **Frontend:** SAP Fiori Horizon UI (`app/fiori-copilot/`), Vanilla JS + CSS (0 Build-Overhead, direkt über CAP Express)
- **Qualität & Betrieb:** 6 automatisierte CAP- & Governance-Tests (`@cap-js/cds-test` + `node:test`), Non-Root `Dockerfile`, `docker-compose.yml`, GitHub Actions CI

---

## Schnellstart (Lokal oder Docker)

```bash
# Lokal mit SAP CAP
npm install
npm test
npm start
# -> Browser öffnen: http://localhost:4004/fiori-copilot/
```

Oder per Docker:
```bash
docker compose up --build
```

### Live-Endpunkte
- **SAP Fiori Horizon UI:** http://localhost:4004/fiori-copilot/
- **OData V4 `$metadata`:** http://localhost:4004/odata/v4/consulting/$metadata
- **Healthcheck:** http://localhost:4004/health

---

## Limitationen
Simuliertes S/4HANA-Datenmodell auf lokalem SQLite/CAP (kein produktives SAP-ERP-System / keine echten RFC-Verbindungen); alle Demo-Kunden und Belegnummern sind synthetisch zu Demonstrationszwecken.
