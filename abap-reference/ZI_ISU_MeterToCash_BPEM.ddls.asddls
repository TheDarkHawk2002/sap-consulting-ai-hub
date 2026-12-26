/* Konzeptionelle Clean-Core CDS-Projektion für SAP IS-U / S/4HANA Utilities.
   Hinweis: Im produktiven IS-U erfolgt die Objektverknüpfung von EMMA_CASE zu
   EVER/EABL/ERCH über EMMA_CASE_OBJ bzw. den typisierten Objekt-Key (OBJKEY). */
@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'SAP IS-U Meter-to-Cash BPEM Clarification View (Clean Core)'
@Metadata.allowExtensions: true
define root view entity ZI_ISU_MeterToCash_BPEM
  as select from emma_case as _Bpem
  association [0..1] to ever as _Contract on $projection.ContractId  = _Contract.vertrag
  association [0..1] to eabl as _Reading  on $projection.ReadingDoc  = _Reading.ablbelnr
  association [0..1] to erch as _Billing  on $projection.ContractId  = _Billing.vertrag
{
  key _Bpem.casenr            as CaseId,
      _Bpem.ccat              as BpemCategory,
      _Bpem.status            as CaseStatus,
      _Bpem.due_date          as MakoDueDate,
      _Contract.vertrag       as ContractId,
      _Contract.anlage        as InstallationId,
      _Reading.ablbelnr       as ReadingDoc,
      _Reading.v_zwstand      as CurrentReading,
      _Billing.belnr          as BillingDoc,
      _Contract,
      _Reading,
      _Billing
}
