# Lösungskonzept: KI-gestützte BPEM-Triage im SAP IS-U Meter-to-Cash-Prozess

**Autor:** Okan Yakin (B.Sc. Informatik, TU Dortmund)  
**Kontext:** SAP S/4HANA Utilities (IS-U) & SAP BTP Clean-Core Side-by-Side Extension  
**Zielgruppe:** SAP-Prozessberatung (z. B. Energiewirtschaft / Versorger), Fachbereich Abrechnung & Entwicklungsteam

---

## 1. Ist-Situation & Problemstellung (Warum es Beratern hilft)
Im operativen Betrieb von Energieversorgern entstehen täglich dutzende bis hunderte **BPEM-Klärungsfälle (`EMMA`)** im *Meter-to-Cash*-Prozess (z. B. durch unplausible Zählerstände in `EL28`, blockierte `UTILMD`-Marktkommunikation beim 24h-Lieferantenwechsel oder offene iMSys-Gerätewechsel in `EG31`).
- **Engpass:** Sachbearbeiter und AMS-Berater müssen jeden Fall manuell öffnen, Vorjahresverbräuche prüfen, BNetzA-/MaKo-Fristen priorisieren und Kunden-/Netzbetreiber-Rückfragen einzeln formulieren.
- **Risiko:** Eine fehlerhafte manuelle Freigabe eines unplausiblen Zählerstandssprungs führt zu Falschrechnungen, Storno-/Nachberechnungsaufwand (`EA15`/`EA20`) und Kundenbeschwerden; eine gerissene MaKo-Frist zu regulatorischen Verstößen.

## 2. Soll-Konzept (Clean-Core Architektur & 4-Augen-Prinzip)
Ein **Read-Only Tool-Calling KI-Copilot** auf SAP BTP (CAP + OData V4) übernimmt die **Vorprüfung, Priorisierung und Entscheidungs-Vorbereitung** – führt jedoch **niemals** unkontrollierte Schreibbuchungen im ERP-Kern aus:

![SAP IS-U Meter-to-Cash & BPEM KI-Triage](diagrams/meter_to_cash_bpem_flow.png)

### Fachliche Entscheidungsmatrix (deterministisch & prüfbar)

| BPEM-Kategorie | Fachliche Regel (Vorprüfung) | KI-Handlungsvorschlag (`AIProposals`) | Zielstatus nach Berater-Freigabe |
|---|---|---|---|
| `PLAUSIBILITY_JUMP` | Abweichung zum Vorjahr **> 35 %** (z. B. +218 %) | **Kontrollablesung / Schätzung (`EL28`)** anfordern – **keine blinde Freigabe!** | `CHECK_READING` |
| `UTILMD_CONFLICT` | MaKo-Stammdatenkonflikt / Frist ≤ 24h | **UTILMD-Klärfall (`EMMA`)** sofort an Netzbetreiber priorisieren | `MAKO_SENT` |
| `METER_SWAP_PENDING` | Zählerwechsel (`EG31`), Abweichung plausibel | Geräte-Stammdaten prüfen & anschließend zur Abrechnung freigeben | `RELEASED` (`BILLING_READY`) |
| `PLAUSIBILITY_MINOR` | Geringe Abweichung (≤ 15 %, z. B. Kältewelle) | Plausible Abweichung zur Abrechnung (`ERCH` / `INVOIC`) freigeben | `RELEASED` (`BILLING_READY`) |

## 3. Clean-Core & Governance-Anforderungen
![SAP BTP Clean-Core Side-by-Side Architektur](diagrams/clean_core_btp_architecture.png)

- **Zero Core Modification:** Alle KI-Logik und UI-Workflows laufen entkoppelt auf SAP BTP (CAP); Kommunikation über standardisierte OData-V4-Schnittstellen.
- **Human-in-the-Loop Pflicht:** Jede Buchung erfordert eine explizite, personenbezogene Freigabe (`approveProposal` / `rejectProposal`).
- **Auditierbarkeit:** Jeder Agenten-Lauf speichert Frage, erkannten Intent, ausgeführte Read-Only-Tools, Latenz und Vorschläge in `AgentAuditLogs`.
- **Praktischer Berater-Nutzen:** 1-Klick-Export der offenen BPEM-Fälle als **CSV** (für Jour-Fixe/Excel) sowie automatisch vorformulierter **Status-/Kunden-Entwurf** zum Kopieren.

---

## 4. Fachliche Geschäftsprozess-Testfälle (Abnahmematrix)

| Test-ID | Szenario | Eingabe / Ausgangsdaten | Erwartetes Ergebnis | Automatisierter Test |
|---|---|---|---|---|
| **TC-01** | **Unplausibler Zählerstandssprung** | `ISU-2026-901`: 133.560 vs. 42.000 kWh (+218 %, 38.450 €) | Copilot schlägt `REQUEST_CHECK_READING` (`EL28`) vor – **niemals** `RELEASE_ISU_BLOCK`; Status nach Freigabe = `CHECK_READING` | `test/consulting.test.js` #4 |
| **TC-02** | **Dringender MaKo-Konflikt (<24h)** | `ISU-2026-909`: UTILMD-Konflikt, MaKo-Frist 14h | Copilot priorisiert `ISU-2026-909` vor Fällen mit längerer Frist & schlägt `OPEN_MAKO_CLARIFICATION` vor → Status `MAKO_SENT` | `test/consulting.test.js` #5 |
| **TC-03** | **Plausible Kleinabweichung (Gutfall)** | `ISU-2026-915`: +8,4 % Abweichung (Kälteperiode) | Copilot schlägt `RELEASE_ISU_BLOCK` vor → nach Berater-Freigabe Status `RELEASED` (`BILLING_READY`) | `test/consulting.test.js` #6 |
| **TC-04** | **Einzelbeleg-Rückfrage im Copilot** | Freitextfrage: *„Warum ist ISU-2026-901 gesperrt?“* | Intent `DOC_LOOKUP` erkannt; nur `lookup_isu_bpem_case` + Governance-Check laufen; konkrete Vorjahreswerte ausgegeben | `test/consulting.test.js` #4 |
| **TC-05** | **Governance-Sperre (Keine blinde Buchung)** | `askCopilot` ohne nachfolgendes `approveProposal` | Keine einzige SAP-Geschäftstabelle (`PurchaseOrders`, `MeterToCashCases`, `WarehouseStocks`) wird verändert | `test/consulting.test.js` #3 |
| **TC-06** | **Ablehnung mit Begründung** | `rejectProposal` durch Berater | Vorschlag = `REJECTED`, Begründung gespeichert, SAP-Fall bleibt unverändert `BLOCKED` | `test/consulting.test.js` #8 |
| **TC-07** | **OData `@readonly` Schreibschutz** | Direktes `PATCH /PurchaseOrders('4500018415')` | Vom CAP-Framework mit HTTP `405` blockiert – Umgehung des 4-Augen-Prinzips technisch unmöglich | `test/consulting.test.js` #10 |
