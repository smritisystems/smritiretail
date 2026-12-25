/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 *
 * Founders
 *
 * * Pushpa Devi Jawahar Mallah
 *   * Founder & Chairperson
 *   * Phone: +91 9324117007
 *   * Email: founder@aitdl.com
 *
 * * Jawahar Ramkripal Mallah
 *   * Founder, Chief Executive Officer (CEO) & Chief Software Architect
 *   * Email: founder@aitdl.com
 *
 * * Websites: aitdl.com | erpnbook.com | smritibooks.com
 *
 * * Version    : 3.16.1
 * * Created    : 2026-07-10
 * * Modified   : 2026-07-14
 * * Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
 * * License    : Proprietary Commercial Software
 */

export interface ProductBatch {
  batchNo: string;
  mfgDate: string;
  expiryDate: string;
  stock: number;
}

export interface Product {
  id: string;
  code: string;
  name: string;
  price: number;
  stock: number;
  category: string;
  isFavorite?: boolean;
  barcode: string;
  gs1Barcode?: string;
  gs1_barcode?: string;
  secondaryBarcodes?: string[]; // Added for secondary barcodes support
  brand?: string; // Added for brand support in template tokens
  color?: string;
  size?: string;
  mrp?: number;
  gstPercentage?: number;
  gst_percentage?: number;
  cessRate?: number;
  cess_rate?: number;
  taxInclusive?: boolean;
  tax_inclusive?: boolean;
  purchaseTaxRate?: number;
  purchase_tax_rate?: number;
  itcEligibility?: string;
  itc_eligibility?: string;
  taxExempt?: boolean;
  tax_exempt?: boolean;
  hsn_code?: string;
  barcodes?: {
    id?: string;
    type: string;
    barcode_type?: string;
    value: string;
    barcode?: string;
    classificationCode?: string;
    classification_code?: string;
    source?: string;
    encodingStandard?: string;
    encoding_standard?: string;
    isPrimary?: boolean;
    is_primary?: boolean;
    isActive?: boolean;
    is_active?: boolean;
    is_tax_inclusive?: boolean;
    isTaxInclusive?: boolean;
  }[]; // Barcode Mapping relationships
  styleCode?: string;
  style_code?: string;
  style?: string;
  article?: string;
  article_no?: string;
  style_article?: string;
  department?: string;
  vendor_code?: string;
  costPrice?: number; // Added for variant cost price support
  sku?: string; // Added for variant SKU support
  hsnCode?: string; // Added for HSN Code support
  unit?: string; // Primary unit of measure (e.g., Pair, Pcs, Box)
  uom?: string; // Unit of measure alias
  taxRate?: number; // Tax rate alias for gstPercentage
  // Extensible Attribute fields
  attributes?: Record<string, string>; // e.g. { "Sole Type": "Rubber", "Color": "Navy", "Size": "M" }
  pricingMode?: "Fixed" | "Weight-based" | "Negotiated" | "Service";
  trackingMode?: "Standard" | "Batch" | "Serial" | "No-stock";
  variantTemplateId?: string; // Reference to VariantTemplate
  weightGrams?: number; // Used for Weight-based pricing
  batches?: ProductBatch[]; // Used for Batch tracking
  serialNumbers?: string[]; // Used for Serial tracking
  primaryImageUrl?: string; // SPIF Primary Product Image
  galleryImages?: string[]; // SPIF Gallery Images URLs list
  buyingPrice?: number; // Dealer / buying price (mapped from buying_price)
  isActive?: boolean; // Product active status (mapped from is_active)
  createdAt?: string; // ISO date string of product creation
  created_at?: string;
  modifiedAt?: string;
  modified_at?: string;
  updatedAt?: string;
  updated_at?: string;
}

export interface AttributeDefinition {
  id: string;
  name: string; // Name (e.g., Sole Type, Material, Screen Size, Molecule, Pack Size)
  label: string; // Human-friendly label (e.g., Sole Type, Material)
  dataType: "text" | "number" | "date" | "select";
  isVariantDimension: boolean; // If true, contributes to variant SKU and grid structure
  isMandatory: boolean;
  validValues: string[]; // Set of allowed values, e.g., ["Rubber", "PU", "PVC"]
  groupId?: string;
  displayOrder?: number;
  isEnabled?: boolean;
  isDynamic?: boolean;
  isSearchable?: boolean;
  isFilterable?: boolean;
  isPrintable?: boolean;
  isBarcodeEnabled?: boolean;
  defaultValue?: string | null;
  tooltip?: string | null;
  validationRules?: string | null;
  multiLangLabels?: Record<string, string>;
}

export interface AttributeGroup {
  id: string;
  name: string; // Name (e.g., "Footwear Standard", "Apparel Basic", "Hardware Fasteners")
  attributeIds: string[]; // Ordered attribute IDs
  gridColumnAttributeId?: string; // E.g. "Size"
  gridRowAttributeId?: string; // E.g. "Color"
  sizeGroupId?: string; // Master Registry size_group code
  colorGroupId?: string; // Master Registry color_group code
}

export interface VariantTemplate {
  id: string;
  styleCode: string; // Parent template style code prefix
  vendorCode?: string; // Governed Vendor Code assigned to the style
  masterValueId?: string; // Canonical Master Registry Article / Style value
  name: string; // Base name of the product line
  brand: string;
  category: string;
  hsnCode: string;
  basePrice: number;
  baseMrp: number;
  baseCostPrice: number;
  gstPercentage: number;
  attributeGroupId: string;
  pricingMode: "Fixed" | "Weight-based" | "Negotiated" | "Service";
  trackingMode: "Standard" | "Batch" | "Serial" | "No-stock";
}

export interface CategoryAttributeGroupMapping {
  category: string;
  attributeGroupId: string;
}

export interface POSProfile {
  id: string;
  name: string;
  cashier: string;
  warehouse: string;
  branch: string;
  isLocked: boolean;
  isArchived: boolean;
}

export interface Shift {
  id: string;
  profileId: string;
  openedAt: string;
  closedAt: string | null;
  openingBalance: number;
  closingBalance: number | null;
  salesCount: number;
  salesValue: number;
  status: "Open" | "Closed" | "Locked";
  cashier?: string;
  warehouse?: string;
  branch?: string;
  startTime?: string;
  endTime?: string | null;
  openingCash?: number;
  closingCash?: number | null;
}

export interface FieldInfo {
  id: string;
  fieldName: string;
  label: string;
  fieldType: string;
  docType: string;
  isStable: boolean;
  description: string;
  sampleValue: string;
}

export interface Formula {
  id: string;
  name: string;
  category: string;
  expression: string;
  meaning: string;
  workedExample: string;
  dataSources: string[];
  interpretation: {
    critical: string;
    monitor: string;
    healthy: string;
  };
  recommendedAction: string;
  value: string;
}

export interface PSVPartySkuTracking {
  productId: string;
  sku: string;
  productName: string;
  invoicedQty: number;      // Quantity dispatched to partner via SalesInvoices
  confirmedSoldQty: number; // Quantity sold by partner (from report)
  returnedQty: number;      // Quantity returned back via SalesReturns
  currentBalance?: number;
  billedQty?: number;
  receivedQty?: number;
  soldQty?: number;
  returnedStockQty?: number;
  transferredQty?: number;
  styleCode?: string | null;
  color?: string | null;
  size?: string | null;
  category?: string | null;
}

export interface PSVParty {
  id: string;
  companyId?: string;
  hostCustomerId?: string;
  deliveryLocationId?: string;
  storeCode?: string;
  storeNameSnapshot?: string;
  city?: string | null;
  state?: string | null;
  stockModel?: "OUTRIGHT_SALE" | "CONSIGNMENT" | "STOCK_ON_APPROVAL";
  name: string;
  location: string;
  stockCount: number;
  sellThrough: number; // percentage
  weeksOfCover: number;
  capitalLocked: number; // in INR
  status: "Healthy" | "Monitor" | "Critical" | "SOLD_OUT" | "Reconciliation Required";
  history: { date: string; sales: number; stock: number }[];
  skuTracking?: PSVPartySkuTracking[]; // per-SKU tracking
}

export interface PSVQuantityReconciliationItem {
  invoice_id: string;
  invoice_no: string;
  invoice_date?: string | null;
  party_id: string;
  party_name: string;
  store_code?: string | null;
  delivery_location_id?: string | null;
  invoice_line_id: string;
  sku: string;
  barcodes?: string[];
  product_name: string;
  style_code?: string | null;
  color?: string | null;
  size?: string | null;
  mrp?: number | null;
  unit_price?: number | null;
  gst_rate?: number | null;
  tax_amount?: number | null;
  taxable_value?: number | null;
  total_amount?: number | null;
  document_qty: number;
  received_qty: number;
  counted_qty: number;
  pending_approval_qty: number;
  approved_qty: number;
  short_qty: number;
  excess_qty: number;
  rejected_qty: number;
  reconciliation_status: "RECONCILED" | "SHORTAGE" | "EXCESS" | "PENDING_APPROVAL" | "UNRECEIVED" | "READY_FOR_RECEIVING" | "HAS_REJECTIONS";
  events_count: number;
  pending_event_ids: string[];
  pending_receipt_ids: string[];
}

export interface PSVQuantityReconciliationSummary {
  total_items: number;
  total_document_qty: number;
  total_received_qty: number;
  total_counted_qty: number;
  total_pending_approval_qty: number;
  total_approved_qty: number;
  total_short_qty: number;
  total_excess_qty: number;
  total_rejected_qty: number;
  reconciled_count: number;
  discrepancy_count: number;
  pending_approval_count: number;
}

export interface PSVInvoiceReconciliationPage {
  total_invoices: number;
  invoice_offset: number;
  invoice_limit: number;
  invoice_count: number;
  has_more: boolean;
}

export interface PSVQuantityReconciliationResponse {
  summary: PSVQuantityReconciliationSummary;
  items: PSVQuantityReconciliationItem[];
  pagination?: PSVInvoiceReconciliationPage | null;
  require_barcode_scan?: boolean;
}

export interface PSVReceiptLineRecord {
  invoice_line_id: string;
  sku: string;
  product_name: string;
  style_code?: string | null;
  color?: string | null;
  size?: string | null;
  expected_qty: number;
  good_qty: number;
  damaged_qty: number;
  counted_qty: number;
  short_qty: number;
  excess_qty: number;
  damaged_reason?: string | null;
  scanned_barcode_counts: Record<string, number>;
  prefilled_barcode_counts: Record<string, number>;
}

export interface PSVReceiptRecord {
  receipt_id: string;
  receipt_number: string;
  invoice_id: string;
  invoice_no: string;
  party_id: string;
  party_name: string;
  receipt_reference?: string | null;
  status: "AWAITING_APPROVAL" | "APPROVED" | "RETURNED";
  remarks?: string | null;
  submitted_by: string;
  submitted_at: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_remarks?: string | null;
  revision_of_receipt_id?: string | null;
  expected_qty: number;
  good_qty: number;
  damaged_qty: number;
  counted_qty: number;
  short_qty: number;
  excess_qty: number;
  lines: PSVReceiptLineRecord[];
}

export interface PSVReceiptListResponse {
  items: PSVReceiptRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface PSVPartnerSalesReportInputLine {
  barcode: string;
  quantity: number;
  reported_sales_amount: number;
}

export interface PSVPartnerSalesReportPreviewLine extends PSVPartnerSalesReportInputLine {
  source_row_count: number;
  resolution_status: "MATCHED" | "UNMATCHED" | "AMBIGUOUS";
  sku?: string | null;
  product_name?: string | null;
  available_qty: number;
  stock_warning: boolean;
}

export interface PSVPartnerSalesReportPreview {
  party_id: string;
  period_start: string;
  period_end: string;
  lines: PSVPartnerSalesReportPreviewLine[];
  total_quantity: number;
  total_reported_sales_amount: number;
  is_duplicate: boolean;
  duplicate_report_id?: string | null;
  period_conflict_report_id?: string | null;
  can_submit: boolean;
}

export interface PSVPartnerSalesReportLine {
  line_id: string;
  barcode: string;
  sku: string;
  product_name_snapshot: string;
  quantity: number;
  reported_sales_amount: number;
  source_row_count: number;
}

export interface PSVPartnerSalesReport {
  report_id: string;
  party_id: string;
  party_name: string;
  period_start: string;
  period_end: string;
  status: "AWAITING_APPROVAL" | "APPROVED" | "RETURNED";
  revision_no: number;
  revision_of_report_id?: string | null;
  submitted_by: string;
  submitted_at: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_remarks?: string | null;
  total_quantity: number;
  total_reported_sales_amount: number;
  lines: PSVPartnerSalesReportLine[];
}

export interface PSVPartnerSalesReportListResponse {
  items: PSVPartnerSalesReport[];
  total: number;
  limit: number;
  offset: number;
}

export interface PSVFloorVariant {
  product_id: string;
  sku: string;
  barcode?: string | null;
  product_name: string;
  style_code?: string | null;
  color?: string | null;
  size?: string | null;
  mrp: number;
  on_hand_qty: number;
  total_pan_india_qty: number;
}

export interface PSVFloorLocation {
  party_id?: string | null;
  location_id?: string | null;
  location_type?: "PARTNER_STORE" | "WAREHOUSE";
  name: string;
  code?: string | null;
  city?: string | null;
  state?: string | null;
  available_qty: number;
  in_transit_qty?: number;
  mrp: number;
}

export interface PSVStockLookupResponse {
  own_party_id?: string | null;
  own_store?: PSVFloorLocation | null;
  query?: string | null;
  product_name?: string | null;
  style_code?: string | null;
  selected_variant?: PSVFloorVariant | null;
  variants: PSVFloorVariant[];
  variant_matrix: PSVFloorVariant[];
  locations: PSVFloorLocation[];
  total_pan_india_qty: number;
  location_count: number;
  same_city_count: number;
}

export interface PSVDailySaleLine {
  barcode?: string;
  sku?: string;
  sold_qty: number;
  sales_amount: number;
}

export interface PSVDailySaleResponse {
  sale_id: string;
  party_id: string;
  pos_bill_number?: string | null;
  sold_units: number;
  sales_amount: number;
  event_ids: string[];
  over_sell_warnings: Array<{
    sku: string;
    sold_qty: number;
    on_hand_qty: number;
    oversold_qty: number;
  }>;
  idempotent_replay: boolean;
}

export interface PSVDailySaleCloseResponse {
  close_id: string;
  party_id: string;
  close_date: string;
  finalized_bills: number;
  sold_units: number;
  net_billed_sales: number;
  commission_earned: number;
  opening_stock: number;
  closing_stock: number;
  close_as_nil_sales_day: boolean;
  remarks?: string | null;
  idempotent_replay: boolean;
}

export interface PSVCommissionPayoutRecord {
  payout_id: string;
  amount: number;
  payment_mode: string;
  paid_at: string;
  notes?: string | null;
}

export interface PSVCommissionStaffSummary {
  staff_user_id: string;
  staff_name: string;
  today_earned: number;
  mtd_cycle_earned: number;
  already_paid_out: number;
  balance_payable: number;
  payout_history: PSVCommissionPayoutRecord[];
}

export interface PSVCommissionSummaryResponse {
  party_id?: string | null;
  staff: PSVCommissionStaffSummary[];
}

export interface PSVFloorLedgerEvent {
  event_id: string;
  movement_type: string;
  source_document_type: string;
  source_document_id: string;
  event_date: string;
  sku: string;
  quantity: number;
  approval_reason?: string | null;
}

export interface Bill {
  id: string;
  timestamp: string;
  items: { product: Product; quantity: number }[];
  total: number;
  customerName?: string;
}

export interface SalesItemLine {
  id?: number | string;
  productId: string;
  product_id?: string;
  code: string;
  name: string;
  color?: string;
  size?: string;
  quantity: number;
  price: number;
  taxRate?: number; // e.g. 18 for 18% GST
  gstRate?: number;
  gst_rate?: number;
  taxAmount: number;
  tax_amount?: number;
  totalAmount: number;
  total_amount?: number;
  taxDeterminationStatus?: "RESOLVED" | "UNRESOLVED";

  // Extended PO Line Item Identifiers
  srNo?: number;
  sr_no?: number;
  articleNo?: string;
  article_no?: string;
  ean?: string;
  barcode?: string;
  vendorStyle?: string;
  vendor_style?: string;
  uom?: string;
  mrp?: number;
  baseCost?: number;
  base_cost?: number;
  taxableValue?: number;
  taxable_value?: number;
  igstAmount?: number;
  igst_amount?: number;
  cgstAmount?: number;
  cgst_amount?: number;
  sgstAmount?: number;
  sgst_amount?: number;
  lineTotal?: number;
  line_total?: number;
  deliveryDate?: string;
  delivery_date?: string;
  siteCode?: string;
  site_code?: string;
  billedQuantity?: number;
  billed_quantity?: number;
  pendingQuantity?: number;
  pending_quantity?: number;
  overbilledQuantity?: number;
  overbilled_quantity?: number;
  lineStatus?: string;
  line_status?: string;
  closureReason?: string;
  closure_reason?: string;
}

export interface Quotation {
  id: string;
  quotationNo: string;
  quotation_no?: string;
  date: string;
  customerName: string;
  customer_name?: string;
  items: SalesItemLine[];
  taxTotal: number;
  tax_total?: number;
  grandTotal: number;
  grand_total?: number;
  status: "Draft" | "Submitted" | "Approved" | "Rejected" | "Cancelled" | "Converted";
  salesOrderId?: string;
  sales_order_id?: string;
}

export interface SalesOrderInvoiceAllocation {
  id: string;
  orderId: string;
  order_id?: string;
  orderNo: string;
  order_no?: string;
  poNumber: string;
  po_number?: string;
  invoiceId: string;
  invoice_id?: string;
  invoiceNo: string;
  invoice_no?: string;
  invoiceDate: string;
  invoice_date?: string;
  poQuantity: number;
  po_quantity?: number;
  poValue: number;
  po_value?: number;
  billedQuantity: number;
  billed_quantity?: number;
  billedValue: number;
  billed_value?: number;
  pendingQuantity: number;
  pending_quantity?: number;
  pendingValue: number;
  pending_value?: number;
  status: string;
  allocationMetadata?: Record<string, any>;
  allocation_metadata?: Record<string, any>;
}

export interface SalesOrder {
  id: string;
  orderNo: string;
  order_no?: string;
  date: string;
  customerName: string;
  customer_name?: string;
  items: SalesItemLine[];
  taxTotal: number;
  tax_total?: number;
  grandTotal: number;
  grand_total?: number;
  status: "Draft" | "Submitted" | "Approved" | "Rejected" | "Confirmed" | "Shipped" | "Cancelled" | string;
  sourceQuotationId?: string;
  source_quotation_id?: string;

  // Extended PO & Execution Metadata
  poNumber?: string;
  po_number?: string;
  poDate?: string;
  po_date?: string;
  deliveryDate?: string;
  delivery_date?: string;
  siteCode?: string;
  site_code?: string;
  siteName?: string;
  site_name?: string;
  deliveryAddress?: string;
  delivery_address?: string;
  vendorCode?: string;
  vendor_code?: string;
  customerId?: string;
  customer_id?: string;
  customerGstin?: string;
  customer_gstin?: string;
  basicTotal?: number;
  basic_total?: number;
  isInterstate?: boolean;
  is_interstate?: boolean;
  totalQty?: number;
  total_qty?: number;
  billedQty?: number;
  billed_qty?: number;
  billedValue?: number;
  billed_value?: number;
  pendingQty?: number;
  pending_qty?: number;
  pendingValue?: number;
  pending_value?: number;
  fulfillmentStatus?: string;
  fulfillment_status?: string;
  poMetadata?: Record<string, any>;
  po_metadata?: Record<string, any>;
  allocations?: SalesOrderInvoiceAllocation[];
}

export interface PrintTemplate {
  id: string;
  title: string;
  labelSize: "50x25" | "50x30" | "75x50" | "100x50";
  printerLanguage: "ZPL" | "TSPL";
  printerFamily: "ZPL" | "TSPL";
  version?: string;
  isActive: boolean;
  isDefaultSize: boolean;
  rawPRN: string;
  fieldMappings?: { token: string; source_field: string }[];
}

export interface PrintProfile {
  id: string;
  name: string;
  templateId: string;
  printerIP: string;
  printerPort: number;
  dpi: number;
  copies: number;
  labelSize: string;
  isDefault: boolean;
}



// Reporting Engine Metadata Types
export interface ReportDefinition {
  id: string;
  name: string;
  description?: string;
  module: string;
  category: string;
  type: "Grid" | "Pivot" | "Chart" | "Matrix" | "Dashboard";
  owner: string;
  version: number;
  dataSources: string[];
  fields: any[]; // field IDs and formatting
  filters: any[];
  grouping: any[];
  aggregations: any[];
  permissions: {
    roleId: string;
    canView: boolean;
    canExport: boolean;
    canEdit: boolean;
  }[];
}

export interface PartnerCounterAssignment {
  customerId: string; // Reference to partner Customer ID
  startDate: string;  // ISO date string
  endDate?: string;   // ISO date string, optional if current/ongoing
}

export interface Staff {
  id: string;
  // 1. Employee Information
  employeeId: string;
  name: string;
  department: string;
  designation: string;
  branch: string;
  dateOfJoining: string;
  reportingManager: string;
  employmentType: "Permanent" | "Contract" | "Part-time";
  counterAssignment?: PartnerCounterAssignment; // Optional placement at partner counter

  // 2. Salary Structure
  salary: {
    fixedMonthly: number;
    commission: {
      type: "None" | "Fixed" | "Percentage" | "Target-based";
      value: number; // e.g., flat amount or percentage
    };
    travelAllowance: {
      type: "None" | "Fixed Monthly" | "Per Kilometer" | "Actual Reimbursement";
      value: number;
    };
    otherAllowances: {
      da: number;
      mobile: number;
      internet: number;
      fuel: number;
    };
  };

  // 3. Notifications Preferences (boolean flags)
  notifications: {
    salaryCredit: boolean;
    commissionEarned: boolean;
    targetAchievement: boolean;
    travelClaimApproval: boolean;
    leaveApproval: boolean;
    attendanceAlerts: boolean;
    holidayWeeklyOff: boolean;
    birthdayAnniversary: boolean;
    policyAnnouncements: boolean;
  };

  // 4. Payment Details
  payment: {
    frequency: "Monthly" | "Weekly" | "Bi-weekly";
    bankDetails: string;
    upi: string;
    salaryEffectiveFrom: string;
    commissionEffectiveFrom: string;
  };

  // 5. Attendance & Performance Metrics (Snapshot/Summary)
  performance: {
    attendancePercentage: number;
    monthlySales: number;
    targetsAssigned: number;
    targetsAchieved: number;
    commissionEarned: number;
    travelClaimStatus: "Pending" | "Approved" | "Rejected" | "None";
  };
}

export interface LedgerEntry {
  id: string;
  date: string;
  account: string;
  type: 'Credit' | 'Debit';
  amount: number;
  referenceId?: string; // invoice ID, payment ID
  referenceType?: 'SalesInvoice' | 'PurchaseInvoice' | 'PaymentReceipt' | 'JournalEntry';
  description?: string;
  balance?: number;
}

export interface StockLedgerEntry {
  id: string;
  timestamp: string;
  productId: string;
  productCode: string;
  productName: string;
  movementType: "IN" | "OUT" | "ADJUSTMENT" | "TRANSFER";
  quantity: number;
  balanceAfter: number;
  referenceDocType: "SalesInvoice" | "PurchaseGRN" | "ManualAdjustment" | "Return";
  referenceDocId: string;
  warehouse: string;
  notes?: string;
  
  // Extended Metadata for granular stock tracking
  user?: string;
  sourceModule?: string;
  bin?: string;
  batch?: string;
  serial?: string;
  quantityIn?: number;
  quantityOut?: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  module: string;
  action: "CREATE" | "UPDATE" | "DELETE" | "APPROVE";
  targetId: string;
  targetName: string;
  oldValue?: string;
  newValue?: string;
  ipAddress?: string;
}

// ============================================================================
// Customer & Customer Group — Policy Inheritance Model
// CustomerGroup defines defaults; Customer inherits and may selectively override.
// A field left `undefined` on a Customer means "inherit from its CustomerGroup".
// Use resolveCustomerPolicy() (src/services/custPolicyEngine.ts) to merge them
// into the shape actually used at billing/checkout time.
// ============================================================================

export type PaymentMethod = "Cash" | "Credit" | "Advance" | "Partial" | "UPI" | "BankTransfer" | "Cheque" | "Card";
export type TaxCategory = "Standard" | "Zero-Rated" | "Exempt" | "Reverse Charge";
export type InvoiceLanguage = "en" | "hi" | "mr" | "gu" | "ta" | "te" | "kn"; // extend as needed
export type RoundingRule = "None" | "Nearest1" | "Nearest5" | "Nearest10";

export interface CustomerGroup {
  id: string;
  name: string; // e.g. "Retail Customers", "Corporate Customers", "Export Customers"

  // Credit Management
  creditLimit: number; // ignored if unlimitedCredit is true
  credit_limit?: number;
  unlimitedCredit: boolean;
  creditDays: number; // payment terms, e.g. 30
  credit_days?: number;
  graceDays: number; // additional days before marked overdue
  creditHold: boolean; // true = new credit sales blocked regardless of limit
  credit_hold?: boolean;
  autoBlockSales: boolean; // true = block sale automatically once limit exceeded
  warningThresholdPercent: number; // e.g. 80 = warn at 80% of credit limit used
  allowOverride: boolean; // can an individual Customer override this group's settings
  overridePermissionRole?: string; // role required to approve an override, e.g. "Store Manager"

  // Tax Rules
  taxInclusive: boolean; // true = prices shown inclusive of tax
  isTaxInclusive?: boolean;
  is_tax_inclusive?: boolean;
  gstPercentageOverride?: number; // if set, overrides item-level GST for this group
  taxCategory?: TaxCategory;

  // Price Policy
  defaultPriceListId?: string;
  defaultPricingBasis?: "MRP" | "RATE";
  defaultAllowPromotionsOnRate?: boolean;
  maxDiscountPercent: number;
  minMarginPercent: number;
  roundingRule: RoundingRule;

  // Payment Policy
  allowedPaymentMethods: PaymentMethod[];
  preferredPaymentMethod?: PaymentMethod;

  // Sales Policy
  allowBackOrders: boolean;
  allowNegativeStockSales: boolean;
  requireApprovalAboveAmount?: number;
  requirePoNumber: boolean;

  // Communication Defaults
  defaultWhatsappTemplateId?: string;
  defaultEmailTemplateId?: string;
  defaultSmsTemplateId?: string;
  invoiceLanguage: InvoiceLanguage;

  // Document Defaults
  invoiceSeriesId?: string; // links to DocumentSeries (numberingEngine)
  quotationSeriesId?: string;
  salesOrderSeriesId?: string;

  // Permissions
  canViewPrice: boolean;
  canViewMargin: boolean;
  canPurchaseOnCredit: boolean;
  canReceiveDiscount: boolean;
}

export interface Customer {
  id: string;
  customerGroupId: string; // every customer must belong to a CustomerGroup

  // Identity
  name: string;
  mobile: string;
  /** @deprecated Use mobile instead */
  phone?: string;
  email?: string;
  gstNumber?: string;
  pan?: string;
  code?: string;
  isDependant?: boolean;
  parentCustomerId?: string;
  parentCustomerName?: string;
  primaryAccountCode?: string;
  primaryAccountName?: string;
  shortName?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  sortOrder?: number;

  // --- Everything below is optional: undefined = inherit from CustomerGroup ---

  // Credit overrides
  creditLimit?: number;
  unlimitedCredit?: boolean;
  creditDays?: number;
  graceDays?: number;
  creditHold?: boolean;

  // Tax overrides
  taxInclusive?: boolean;
  isTaxInclusive?: boolean;
  is_tax_inclusive?: boolean;
  gstPercentageOverride?: number;
  taxCategory?: TaxCategory;

  // Pricing overrides
  priceListId?: string;
  priceGroupCode?: string;
  itemClassificationPriceFactorApplicable?: boolean;
  discountPercent?: number;
  pricingBasis?: "MRP" | "RATE";
  allowPromotionsOnRate?: boolean;

  // Payment overrides
  preferredPaymentMethod?: PaymentMethod;

  // Sales overrides
  salesPerson?: string;
  salesperson?: string; // added to match lowercase property
  territory?: string;
  preferredWarehouse?: string;
  route?: string;

  // Address Details
  alternateMobile?: string;
  customerType?: "Individual" | "Business";
  aadhaar?: string;
  billingAddressLine1?: string;
  billingAddressLine2?: string;
  billingCity?: string;
  billingState?: string;
  billingCountry?: string;
  billingPincode?: string;
  shippingSameAsBilling?: boolean;
  shippingAddressLine1?: string;
  shippingAddressLine2?: string;
  shippingCity?: string;
  shippingState?: string;
  shippingCountry?: string;
  shippingPincode?: string;

  // Overrides & Additional Info
  creditLimitOverride?: number;
  creditDaysOverride?: number;
  openingBalance?: number;
  openingBalanceType?: "Dr" | "Cr";
  blacklisted?: boolean;
  photoUrl?: string;
  dateOfBirth?: string;
  anniversaryDate?: string;
  gender?: string;
  occupation?: string;
  preferredLanguage?: string;
  loyaltyMember?: boolean;
  loyaltyTier?: string;
  loyaltyPointsBalance?: number;
  leadSource?: string;
  notes?: string;
  city?: string;
  mailingAddresses?: any[];
  priceGroup?: string;
  religion?: string;
  ageGroup?: string;
  gstin?: string;

  // Communication overrides
  preferredLanguageEnum?: InvoiceLanguage;
  marketingOptIn?: boolean;

  // --- Always customer-specific, never inherited ---
  outstanding: number; // current amount owed, updated by ledger transactions
  status: "Active" | "Inactive" | "Blocked" | string;
  createdDate: string;
  lastPurchaseDate?: string;
  lastPaymentDate?: string;
  tags?: string[];
  storeCode?: string;
  servicingStoreName?: string;
  primaryRepName?: string;
}

// The resolved, ready-to-use shape after merging a Customer's overrides
// on top of its CustomerGroup's defaults. Nothing downstream (billing,
// checkout, pricing) should read Customer or CustomerGroup fields directly —
// always go through resolveCustomerPolicy() and use this instead.
export interface ResolvedCustomerPolicy {
  creditLimit: number;
  unlimitedCredit: boolean;
  creditDays: number;
  graceDays: number;
  creditHold: boolean;
  autoBlockSales: boolean;
  warningThresholdPercent: number;
  taxInclusive: boolean;
  gstPercentageOverride?: number;
  taxCategory?: TaxCategory;
  priceListId?: string;
  pricingBasis: "MRP" | "RATE";
  allowPromotionsOnRate: boolean;
  maxDiscountPercent: number;
  minMarginPercent: number;
  roundingRule: RoundingRule;
  preferredPaymentMethod?: PaymentMethod;
  allowBackOrders: boolean;
  allowNegativeStockSales: boolean;
  requireApprovalAboveAmount?: number;
  requirePoNumber: boolean;
  invoiceLanguage: InvoiceLanguage;
  canViewPrice: boolean;
  canViewMargin: boolean;
  canPurchaseOnCredit: boolean;
  canReceiveDiscount: boolean;
}

export interface CreditCheckResult {
  allowed: boolean;
  reason?: string;
  effectiveCreditLimit: number;
  currentOutstanding: number;
  wouldBeOutstanding: number;
  usagePercentAfter: number;
  warningTriggered: boolean;
}

// ============================================================================
// Sales Invoice and Sales Return — Large Format Retail & GST 2.0
// ============================================================================

export interface SalesInvoiceItemLine {
  productId: string;
  code: string;
  name: string;
  quantity: number;
  price: number;
  mrp?: number;
  disc?: number;
  discount?: number;
  hsnCode: string;
  gstRate: number; // e.g. 18 for 18% GST
  taxAmount: number;
  totalAmount: number;
}

export interface SalesInvoice {
  id: string;
  invoiceNo: string;
  date: string;
  createdAt?: string;
  modifiedAt?: string;
  customerId: string; // link to Customer (e.g. Reliance, Shoppers Stop, Lifestyle)
  items: SalesInvoiceItemLine[];
  taxTotal: number;
  grandTotal: number;
  isInterstate: boolean;
  eWayBillNo?: string;
  status: "Draft" | "Submitted" | "Approved" | "Cancelled";
}

export interface SalesReturnItemLine {
  productId: string;
  quantity: number;
  price: number;
  gstRate: number; // e.g. 18 for 18% GST
  taxAmount: number;
  totalAmount: number;
}

export interface SalesReturn {
  id: string;
  returnNo: string;
  originalInvoiceId: string;
  items: SalesReturnItemLine[];
  creditNoteNumber: string;
  date: string;
  reason: string;
  taxTotal: number;
  grandTotal: number;
  isInterstate: boolean;
  status: "Draft" | "Submitted" | "Approved" | "Cancelled";
}

export interface UserPreferences {
  theme: "light" | "dark";
  /** Active preset ID — drives the full visual configuration */
  presetId?: string;
  /** Density override — "compact" | "comfortable" | "spacious" */
  density?: "compact" | "comfortable" | "spacious";
  /** Font scale override — "sm" | "md" | "lg" */
  fontScale?: "sm" | "md" | "lg";
  /** Optional per-user accent colour hex override */
  accentOverride?: string | null;
  language: string;
  timeZone: string;
  billingGridLayout?: {
    version: 2;
    invoice: { order: string[]; visible: string[] };
    salesOrder: { order: string[]; visible: string[] };
  } | null;
}


export interface User {
  id: string; // Keep for Staff-compatibility
  userId: string;
  companyId?: string;
  employeeId: string;
  username: string;
  passwordHash: string; // Plain password or bcrypt hash
  role: string;
  status: "Active" | "Inactive" | "Suspended" | "Locked" | "Resigned";
  failedAttempts?: number;
  lockedUntil?: string;
  accountExpiresAt?: string | null;
  allowInBilling?: boolean;

  // Personal/Contact Info
  photo: string; // base64 or url
  fullName: string;
  displayName: string;
  employeeCode: string;
  gender: string;
  dateOfBirth: string;
  mobile: string;
  alternateMobile?: string;
  email: string;
  emergencyContact: string;
  address: string;
  landmark?: string;
  city: string;
  state: string;
  country: string;
  pinCode: string;

  // Staff Fields
  department: string;
  designation: string;
  branch: string;
  departmentId?: string;
  designationId?: string;
  branchId?: string;
  dateOfJoining: string;
  reportingManager: string;
  employmentType: "Permanent" | "Contract" | "Part-time";
  allowedBranches: string[];

  // Salary Structure
  salary?: {
    fixedMonthly: number;
    commission: {
      type: "None" | "Fixed" | "Percentage" | "Target-based";
      value: number;
    };
    travelAllowance: {
      type: "None" | "Fixed Monthly" | "Per Kilometer" | "Actual Reimbursement";
      value: number;
    };
    otherAllowances: {
      da: number;
      mobile: number;
      internet: number;
      fuel: number;
    };
  };

  // Notification Preferences (Mutes)
  notificationSettings: {
    salaryCredit: boolean;
    commissionEarned: boolean;
    targetAchievement: boolean;
    travelClaimApproval: boolean;
    leaveApproval: boolean;
    attendanceAlerts: boolean;
    holidayWeeklyOff: boolean;
    birthdayAnniversary: boolean;
    policyAnnouncements: boolean;
  };

  // Payment Details & Statutory KYC
  payment?: {
    frequency: "Monthly" | "Weekly" | "Bi-weekly";
    paymentMode?: "Bank Transfer" | "NEFT/RTGS" | "Cheque" | "Cash" | "UPI";
    bankName?: string;
    accountNumber?: string;
    ifscCode?: string;
    branchName?: string;
    accountType?: "Savings" | "Current" | "Salary";
    nameAsPerBank?: string;
    bankDetails: string;
    upi: string;
    salaryEffectiveFrom: string;
    commissionEffectiveFrom: string;
    panNumber?: string;
    aadhaarNumber?: string;
    providentFundUan?: string;
    esicNumber?: string;
    bloodGroup?: string;
    fatherSpouseName?: string;
    maritalStatus?: string;
    emergencyContactRelation?: string;
    permanentAddress?: string;
  };

  // Attendance & Performance
  performance?: {
    attendancePercentage: number;
    monthlySales: number;
    targetsAssigned: number;
    targetsAchieved: number;
    commissionEarned: number;
    travelClaimStatus: "Pending" | "Approved" | "Rejected" | "None";
  };

  preferences: UserPreferences;
}

export interface Supplier {
  id: string;
  name: string;
  vendorCode: string;
  taxRegistrationNumber: string;
  category: string;
  address: string;
  landmark?: string;
  contactDetails: string;
}

export interface PurchaseItem {
  productId: string;
  code: string;
  name: string;
  color: string;
  size: string;
  quantity: number;
  receivedQuantity: number;
  price: number;
  taxRate: number;
  taxAmount: number;
  totalAmount: number;
}

export interface PurchaseOrder {
  id: string;
  orderNo: string;
  date: string;
  supplierId: string;
  supplierName: string;
  expectedDeliveryDate: string;
  company: string;
  currency: string;
  items: PurchaseItem[];
  taxTotal: number;
  grandTotal: number;
  receivedPercentage: number;
  status: "Draft" | "Confirmed" | "Complete" | "Cancelled";
  remarks: string;
  paidAmount: number;
  submittedBy?: string;
  submittedAt?: string;
  amendedFromId?: string;
}

export interface GoodsReceipt {
  id: string;
  receiptNo: string;
  date: string;
  purchaseOrderId: string;
  supplierName: string;
  items: {
    productId: string;
    code: string;
    name: string;
    color: string;
    size: string;
    quantityReceived: number;
  }[];
}

export interface CustomerPriceGroup {
  id: string;
  code: string;
  description: string;
  paymentTerms: string;
  creditDays: number;
  destTaxType: "Local" | "Interstate" | "Export" | "SEZ (With Tax)" | "SEZ (Without Tax)" | "Exempt" | string;
  creditLimit: number;
  itemClassificationPriceFactorApplicable: boolean;
  allowCreditInvoice: boolean;
  allowCashInvoice: boolean;
  taxExclusiveInvoice: boolean;
  isTaxInclusive?: boolean;
  is_tax_inclusive?: boolean;
  allowMiscIssue: boolean;
  status?: "Active" | "Inactive";
  linkedCustomerCount?: number;
  linkedFactorCount?: number;
  createdAt?: string;
  modifiedAt?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Canonical Vendor 360 & Universal Party Types
// ─────────────────────────────────────────────────────────────────────────────
export type {
  VendorStatus,
  PartyRole,
  PartyType,
  SupplierType,
  CommercialClassification,
  TaxTreatment,
  MSMECategory,
  AddressType,
  ContactCategory,
  BankAccountType,
  BankVerificationStatus,
  VendorBankAccount,
  VendorContact,
  VendorAddress,
  VendorCommercial,
  VendorCompliance,
  VendorSummary,
  VendorDetail,
  VendorCreateRequest,
  VendorUpdateRequest,
  VendorMergeRequest,
  VendorMergeResponse,
  VendorTabId,
} from "./types/vendor.ts";
