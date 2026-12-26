"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.22.0
Created      : 2026-07-11
Modified     : 2026-10-19
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

# SMRITI database models init
from .crm import (
    CustomerGroup, Customer, CustomerGSTRegistration, CustomerDeliveryLocation,
    CustomerCreditLedgerEntry, CustomerPolicy, CustomerPriceGroup, CustomerRelationship,
    CustomerCompanyRelationship,
)
from .inventory import Product, StockMovement, WarehouseLocation
from .sales import (
    SalesInvoice, SalesInvoiceItem, SalesOrderReservation,
    SalesOrder, SalesOrderItem,
    SalesQuotation, SalesQuotationItem,
    SalesReturn, SalesReturnItem,
    InvoiceCustomerChangeLog, SalesOrderInvoiceAllocation,
    SalesOrderAdvanceReceipt,
    CreditNote,
)
from .customer_article_mapping import CustomerArticleMapping
from .customer_po import CustomerPurchaseOrder, CustomerPurchaseOrderLine
from .tenant import Company, Branch
from .company_policy import CompanyBankAccount, CompanyPolicySetting, ComplianceThreshold
from .company_registry import CompanyDatabaseRegistry
from .menu import SmritiMenu
from .auth import User, RefreshTokenBlacklist, UserRole
from .purchase import (
    Supplier,
    PurchaseOrder, PurchaseOrderItem,
    PurchaseReceipt, PurchaseReceiptItem,
    PurchaseBill, PurchaseBillItem,
    PurchaseRequisition, PurchaseRequisitionItem,
    SupplierRfq, SupplierRfqItem,
    SupplierQuotation, SupplierQuotationItem,
)
from .pos import CashRegister, Shift, ShiftCashTransaction, TillDrawerEvent
from .payment_ledger import (
    PaymentTransaction,
    InvoicePaymentAmendment,
    CardClearingBatch,
    CardClearingBatchItem,
)
from .product_identity import BarcodeProvider, IdentityRule, ProductIdentity
from .user_assignment import UserCompanyAssignment, UserBranchAssignment
from .workflow import WorkflowEvent
from .supplier_payment import SupplierPayment
from .report_schedule import ReportSchedule, ReportDispatchLog
from .role import Role
from .hr import AttendanceRecord, LeaveBalance, LeaveRequest, WageStatement
from .staff_profile import StaffProfile
from .size_groups import SizeGroup, SizeGroupValue
from .staff_profile_history import StaffProfileHistory
from .staff_placement import StaffPlacementAssignment


# CRM, Loyalty Program & Universal Incentive Commission Engine (SICE)
from .loyalty import LoyaltyTier, LoyaltyRule, LoyaltyMember, LoyaltyPointsLedger
from .commission import CommissionProgram, CommissionRule, CommissionParticipant, CommissionLedger

# Commercial Growth Engine - Promotions, Campaigns & Referrals
from .promotions import PromotionCampaign, PromotionRule, Coupon, PromotionRedemption
from .referral import ReferralProgram, ReferralRelationship, ReferralReward

# Operations & Fulfillment Engine
from .fulfillment import (
    PackingSlip, PackingSlipItem,
    SalesSourceInvoiceAllocation,
    Dispatch, DispatchItem,
    DeliveryCommissionSettlement, ReverseLogisticsReturn
)

# Cost & Profitability Intelligence Engine
from .profitability import ProductCostValuation, TransactionCostSnapshot, InvoiceProfitabilityLedger

# Reporting & Analytics Engine (Excel Grid, Flexi Studio, Chart Engine, Dashboard Manager)
from .reporting import ReportDefinition, ReportSavedView, Dashboard, DashboardWidget

# Step 1 Platform Baseline Schema Contracts
from .control import (
    ControlCompany,
    ControlCompanyDatabase,
    ControlUser,
    ControlPSVConfig,
)
from .outbox import IntegrationOutboxEvent
from .psv import (
    PSVParty,
    PSVPartySkuTracking,
    PSVPartnerSalesReport,
    PSVPartnerSalesReportLine,
    PSVStockEvent,
    PSVStockBalance,
)

# System Configuration & Integration Models
from .system import SystemConfig, TallyConfig

# Canonical Tax Invoice Template & Artifact Governance Models
from .tax_inv_template import (
    TaxInvoiceTemplate,
    TaxInvoiceTemplateVersion,
    InvoiceDocumentArtifact,
)

# Canonical Universal Party & Universal Item Master Models (Slice 2)
from .party import (
    Party,
    PartyRole,
    CustomerProfile,
    SupplierProfile,
    PartyAddress,
    PartyContact,
    SupplierBankAccount,
    VendorIdentityMigration,
)
from .item_master import (
    Item,
    ItemVariant,
    ItemBarcode,
    BarcodeRegistryAudit,
    ItemUOMSetting,
    ItemPrice,
    ItemTaxProfile,
    ItemSupplierSetting,
    ItemSalesSetting,
    ItemInventoryPolicy,
)
from .article_profile import ArticleCreationProfile
from .tax_management import (
    HsnClassificationRule as HsnClassificationRule,
    TaxRateRevision as TaxRateRevision,
)
from .payment_mode import PaymentMode as PaymentMode
from .chain_governance import (
    ChainNodePolicy as ChainNodePolicy,
    VisibilityScopeProfile as VisibilityScopeProfile,
)

# Canonical Pricing, Payment Ledger & Document Sequence Models (Slice 4)
from .pricing import (
    PriceBook,
    PriceBookEntry,
    CustomerPriceTier,
    CustomerPriceAssignment,
    SalesFactor,
    ItemPriceRevision,
)
from .payment_ledger import (
    PaymentTransaction,
    PaymentAllocation,
)
from .numbering import (
    DocumentSeries,
    NumberingAuditLog,
)

# Canonical Approval & Communicator Models (Slice 5)
from .approval import (
    ApprovalPolicy,
    ApprovalRequest,
    ApprovalAction,
)
from .communicator import (
    CommunicatorTemplate,
    CommunicatorLog,
)

# Canonical Capability & Workspace Models (Slice 6)
from .capability_template import (
    PlatformCapability,
    WorkspaceTemplate,
    TenantCapabilityBinding,
    UserWorkspaceConfig,
)

# Canonical Outbox Models (Slice 7)
from .outbox import (
    OutboxEvent,
)

# Canonical Authoritative Double-Entry Accounting Models (Slice 8, 9 & 11)
from .accounting import (
    Account,
    JournalVoucher,
    GeneralLedgerEntry,
    AccountBalanceSnapshot,
    FiscalYear,
    FiscalPeriod,
    BankStatement,
    BankStatementLine,
    CurrencyExchangeRate,
)

# Global Reference Data & Localization Models (P1.1)
from .localization import (
    CountryRef,
    StateRef,
    DistrictRef,
    PostalCodeRef,
    LanguageRef,
    LocaleRef,
    TranslationKeyRef,
    TranslationRef,
    CurrencyRef,
    UnitOfMeasurementRef,
    UOMConversionRef,
    TaxReferenceRef,
    HsnSacCodeRef,
    PlatformReferenceData,
)

# Governed Logic & Reproducibility Models (P1.4 & P1.5)
from .governed_logic import (
    FormulaDefinition,
    BusinessRuleDefinition,
    PolicyDefinition,
    WorkflowDefinition,
)

# Distribution Engine Models (Section 8)
from .distribution import (
    DistributionTerritory,
    DealerAssignment,
    DistributionOrder,
    DistributionOrderItem,
    EWayBill,
)

# E-Commerce Channel & Marketplace Integration Models (Section 9)
from .ecom import (
    EcomChannel,
    EcomSkuMapping,
    EcomOrderImport,
    EcomStockSyncLog,
    EcomReconciliation,
)

# Offline Synchronization Models (Section 10)
from .sync import (
    POSOfflineSyncQueue,
)

# Analytics Plane Models (Section 11)
from .analytics import (
    AnalyticsDailySalesFact,
)

# Compliance & Audit Models (Section 12)
from .audit import (
    ComplianceImmutableAuditLog,
)

# Legacy Migration Registry (Sprint 2)
from .legacy_menu_map import LegacyMenuMap

# SMRITI System Parameters Subsystem & Governance Engine
from .system_parameter import SystemParameter

# Barcode Billing CSV Templates & Statutory Import Audit Logs
from .billing_csv import BillingCsvTemplate, BillingCsvImportLog

# SMRITI Unified Identity & Governance Control Plane (Phase 1)
from .identity_registry import (
    SmritiIdentityRegistry,
    SmritiNumberingRegistry,
    SmritiIdentityAlias,
    SmritiIdentityAllocationLog,
)

# PO Vendor Product Control — Phase 2 (v6.42.0)
from .vendor_product_assignment import (
    VendorProductAssignment,
    POProductDecisionLog,
)

# Inward Landed Cost & Freight Engine (v3.33.0)
from .inward_cost import (
    InwardCostComponentType,
    InwardCostComponent,
    InwardCostAllocation,
    InwardCostAdjustment,
)

# Goods Receipt Note — canonical inward receiving record (v1.0.0 — 2026-09-23)
from .goods_receipt import (
    GoodsReceiptNote,
    GoodsReceiptLine,
)

# B2B Dispatch Batch — persistent dispatch session replacing in-memory caches (v1.0.0 — 2026-09-23)
from .dispatch_batch import (
    DispatchBatch,
    DispatchBatchInvoice,
)

# KPI Definition Registry — data-driven KPI configuration for Executive Hub dashboards (v1.0.0 — 2026-09-24)
from .kpi_definition import KPIDefinition

# SMRITI Transaction Integrity Engine (STIE) — Universal Idempotency & Concurrency Ledger
from .transaction_integrity import TransactionIdempotencyRecord



# Gift Cards, Gift Vouchers & E-Invoice Studio (v3.119.0 - 3.120.0, 2026-10-04)
from .gift_cards import GiftCard, GiftCardTransaction, GiftVoucher
from .einvoice import EInvoice, EInvoiceBatch
from .retail_floor import SalesAdviceSlip, SalesAdviceSlipItem, WalkinRegister, ServiceOrder
from .franchisee import FranchiseeRemittance, FranchiseePayinSlip
