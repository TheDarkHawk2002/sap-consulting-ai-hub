# SAP Consulting AI Hub

**Clean-Core SAP BTP Side-by-Side Extension (`SAP CAP` + `OData V4` + `SAP Fiori Horizon UI` + `Governed Tool-Calling AI Copilot`) für SAP-Beratungsunternehmen (S/4HANA Utilities / IS-U Meter-to-Cash, MM, EWM & Consulting Delivery).**

Dieses Projekt zeigt praxisnah, wie ein SAP-Beratungshaus KI-Agenten nach **SAP Clean-Core-Prinzipien** (ohne Modifikation des ERP-Kerns) in bestehende S/4HANA- und SAP-IS-U-Geschäftsprozesse integriert: **fragen- & belegspezifisches Read-Only Tool-Calling**, **fachlich korrekte BPEM-Entscheidungsregeln**, **Human-in-the-Loop Freigabe (4-Augen-Prinzip)** vor jeder Buchung und ein **revisionssicheres Audit-Log**.

> **Prozessberatung & Fachkonzept:** Das vollständige 1-Seiter-Lösungskonzept inkl. Entscheidungsmatrix und 7 Abnahmetestfällen (`TC-01`–`TC-07`) liegt unter [`docs/Loesungskonzept_KI_Meter_to_Cash.md`](docs/Loesungskonzept_KI_Meter_to_Cash.md).

---

## Architektur & SAP IS-U Entscheidungslogik (Clean Core)

### SAP BTP Side-by-Side Architektur (Zero Core Modification)
![SAP BTP Clean-Core Architektur](docs/diagrams/clean_core_btp_architecture.png)

### SAP IS-U Meter-to-Cash BPEM-Entscheidungsfluss (EL28 / EMMA / ERCH)
Unplausible Zählerstandssprünge (`> 35 %` Abweichung wie `ISU-2026-901` mit `+218 %`) werden **niemals blind zur Abrechnung freigegeben**, sondern gezielt als **Kontrollablesung / Schätzung (`EL28`)** eingestuft. Dringende MaKo-Fristen (`≤ 24h`) lösen vorrangig einen **UTILMD-Klärfall (`EMMA`)** aus.

![SAP IS-U Meter-to-Cash BPEM Entscheidungsfluss](docs/diagrams/meter_to_cash_bpem_flow.png)

---

## Praktischer Nutzen im Beratungsalltag & Live-UI

### 1. SAP Fiori Horizon Cockpit (Live-Prozesskette & Modul-Risiko)
Live-KPIs über OData V4 (`getDashboardKpis`) für drei Beratungsmandanten (**RuhrLogistik GmbH** – EWM/MM, **Rhein-Ruhr Energieversorgung AG** – S/4HANA Utilities / IS-U, **Westfalen Industriewerke** – MM/SD), eine klickbare **Live Meter-to-Cash Prozesskette** je BPEM-Phase sowie ein **Modul-Risiko-Balkendiagramm**.

![SAP Fiori Cockpit](docs/screenshots/01_sap_cockpit.png)

### 2. Governed SAP KI-Copilot (Intent-/Beleg-Routing, Tool-Trace & 1-Klick Berater-Mail)
Der Agent erkennt konkrete Belegnummern (`ISU-2026-901`, `4500018415`, `MAT-10042`, `INC-8841`) und Modul-Intents (`DOC_LOOKUP`, `ISU_M2C`, `LOGISTICS_EWM`, `MM_ORDERS`, `SLA_TICKETS`, `OVERVIEW`) und ruft **nur die relevanten Read-Only CDS-Tools** auf:
- **Einzelbeleg-Prüfung (`DOC_LOOKUP`):** Führt gezielt 2 Tools aus (z. B. `lookup_isu_bpem_case` + Governance-Regelwerk) statt blind alle Tabellen abzufragen.
- **Berater-Alltag:** Erzeugt zusätzlich zu den Human-in-the-Loop-Vorschlägen direkt eine **kopierbare Status-Mail / Ticket-Notiz** (`consultantDraft`) für den Kunden-Jour-Fixe.
- **4-Augen-Prinzip:** Erst nach Klick auf **„Freigeben & in SAP buchen“** (`approveProposal`) wird der Zielstatus (`CHECK_READING`, `MAKO_SENT`, `RELEASED`, `APPROVED`) transaktional gebucht.

![SAP KI-Copilot mit Tool-Trace und Freigabe](docs/screenshots/02_sap_ai_copilot_trace.png)

### 3. S/4HANA & IS-U Prozesse (OData V4 + 1-Klick Excel-CSV-Export)
Alle Tabellen (`MeterToCashCases`, `PurchaseOrders`, `WarehouseStocks`, `ConsultingTickets`) werden direkt über `/odata/v4/consulting/...` mit **SAP Fiori Elements Annotations** (`srv/annotations.cds`) bereitgestellt. Die IS-U BPEM-Klärungsliste hebt kritische MaKo-Fristen (`≤ 24h`) sowie Plausibilitätssprünge (`> 35 %`) farblich hervor und lässt sich mit 1 Klick als **Excel-kompatible UTF-8-CSV** für den Kunden-Jour-Fixe exportieren.

![S/4HANA OData V4 Prozesse](docs/screenshots/03_s4hana_odata_processes.png)

### 4. Clean Core, SAP BTP `mta.yaml` & ABAP Cloud / RAP Äquivalente
Zeigt Architekturdiagramm, IS-U BPEM-Entscheidungsfluss sowie die On-Stack **ABAP Cloud / RAP Referenzen**:
- [`abap-reference/ZI_ISU_MeterToCash_BPEM.ddls.asddls`](abap-reference/ZI_ISU_MeterToCash_BPEM.ddls.asddls) (`EMMA_CASE`, `EVER`, `EABL`, `ERCH`)
- [`abap-reference/ZI_PurchaseOrder_AI.ddls.asddls`](abap-reference/ZI_PurchaseOrder_AI.ddls.asddls) & [`ZI_PurchaseOrder_AI.bdef`](abap-reference/ZI_PurchaseOrder_AI.bdef)

![Clean Core und ABAP RAP Referenz](docs/screenshots/04_clean_core_abap_rap.png)

---

## Tech-Stack
- **SAP Framework:** SAP Cloud Application Programming Model (`@sap/cds`), CDS-Datenmodell (`db/schema.cds`), OData V4, Fiori Elements Annotations (`srv/annotations.cds`), SAP BTP `mta.yaml`
- **KI-Engineering & Governance:** Intent-/Beleg-Routing Agent (`srv/agent/sapAgent.js`), differenzierte IS-U BPEM-Regeln, Human-in-the-Loop `AIProposals`, Audit-Log (`AgentAuditLogs`), kopierbare Kunden-Statusmail (`consultantDraft`)
- **Prozessberatung & ABAP-Brücke:** 1-Seiter-Fachkonzept & Testmatrix (`docs/Loesungskonzept_KI_Meter_to_Cash.md`), ABAP Cloud CDS View Entities (`abap-reference/`)
- **Qualität & Betrieb:** **11 automatisierte CAP-, Mandanten-, Security- (`@readonly`) & Geschäftsprozess-Tests** (`@cap-js/cds-test` + `node:test`), Non-Root `Dockerfile` (`node:22-slim`), `docker-compose.yml`, GitHub Actions CI

---

## Schnellstart (Lokal oder Docker)

```bash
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
Simuliertes S/4HANA-/IS-U-Datenmodell auf lokalem SQLite/CAP (kein produktives SAP-ERP-System / keine echten RFC- oder AS4-MaKo-Verbindungen); alle Demo-Kunden, MaLo-IDs und Belegnummern sind synthetisch zu Demonstrationszwecken.
