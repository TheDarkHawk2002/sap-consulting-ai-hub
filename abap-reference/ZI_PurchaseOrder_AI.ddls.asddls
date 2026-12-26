@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'MM Purchase Order Projection for Clean-Core AI Copilot'
@Metadata.allowExtensions: true
define root view entity ZI_PurchaseOrder_AI
  as select from ekko as _Header
  association [1..1] to I_Supplier as _Vendor on $projection.VendorId = _Vendor.Supplier
{
  key _Header.ebeln                         as PoNumber,
      _Header.lifnr                         as VendorId,
      _Vendor.SupplierName                  as VendorName,
      _Header.ekorg                         as PurchasingOrg,
      _Header.bukrs                         as CompanyCode,
      _Header.aedat                         as CreatedOn,
      case when _Header.procstat = '02'
           then 'PENDING'
           else 'APPROVED'
      end                                   as ApprovalStatus,
      _Vendor
}
