/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-20
 * Modified     : 2026-12-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Capability    : @SmritiCapability(entity="customer", capability="customer.crud", role="ADAPTER", canonicalOwner="src/components/customer/CustMasterWs.tsx")
 */

import {
  RetailCustomerRecord,
  CustomerAddressEntry,
  CustomerAddressType,
  getCustomerAddressFingerprint,
} from "./types.ts";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";

export const DEFAULT_MAILING_ADDRESS: CustomerAddressEntry = {
  code: "001",
  addressType: "mailing",
  contactPerson: "",
  storeCode: "",
  billingStoreCode: "",
  shippingStoreCode: "",
  address1: "",
  address2: "",
  address3: "",
  address4: "",
  address5: "",
  locality: "",
  city: "Gorakhpur",
  postalCode: "",
  state: "Uttar Pradesh",
  zone: "North",
  country: "India",
  officePhone: "",
  homePhone: "",
  mobilePhone: "",
  faxNumber: "",
  email1: "",
  email2: "",
  email3: "",
  isDefault: true,
};

export const createDefaultMailingAddress = (
  overrides: Partial<CustomerAddressEntry> = {}
): CustomerAddressEntry => ({
  ...DEFAULT_MAILING_ADDRESS,
  ...overrides,
});

export const createDefaultAddressSet = (): CustomerAddressEntry[] => [
  createDefaultMailingAddress({ code: "001", addressType: "mailing" }),
  createDefaultMailingAddress({ code: "002", addressType: "billing" }),
  createDefaultMailingAddress({ code: "003", addressType: "shipping" }),
];

export const normalizeMailingAddresses = (
  addresses: unknown,
  fallback: Partial<CustomerAddressEntry> = {}
): CustomerAddressEntry[] => {
  const source =
    Array.isArray(addresses) && addresses.length > 0
      ? addresses
      : [createDefaultMailingAddress(fallback)];
  const normalized = source.map((address, index) => ({
    ...DEFAULT_MAILING_ADDRESS,
    ...(address as Partial<CustomerAddressEntry>),
    code: (address as Partial<CustomerAddressEntry>).code || String(index + 1).padStart(3, "0"),
    addressType: ((address as Partial<CustomerAddressEntry>).addressType ??
      (address as any).address_type ??
      "mailing") as CustomerAddressType,
    storeCode:
      (address as Partial<CustomerAddressEntry>).storeCode ?? (address as any).store_code ?? "",
    billingStoreCode:
      (address as Partial<CustomerAddressEntry>).billingStoreCode ??
      (address as any).billing_store_code ??
      "",
    shippingStoreCode:
      (address as Partial<CustomerAddressEntry>).shippingStoreCode ??
      (address as any).shipping_store_code ??
      "",
    isDefault: Boolean(
      (address as Partial<CustomerAddressEntry>).isDefault ?? (address as any).is_default
    ),
  }));
  const complete: CustomerAddressEntry[] = [...normalized];
  if (!complete.some(address => address.addressType === "billing")) {
    complete.push(
      createDefaultMailingAddress({
        code: String(complete.length + 1).padStart(3, "0"),
        addressType: "billing",
      })
    );
  }
  if (!complete.some(address => address.addressType === "shipping")) {
    complete.push(
      createDefaultMailingAddress({
        code: String(complete.length + 1).padStart(3, "0"),
        addressType: "shipping",
      })
    );
  }

  const deduplicated = complete.reduce<CustomerAddressEntry[]>((result, address) => {
    const storeCode = address.storeCode || address.shippingStoreCode || address.billingStoreCode;
    if (storeCode) {
      const existingStoreIndex = result.findIndex(
        existing =>
          (existing.storeCode || existing.shippingStoreCode || existing.billingStoreCode) ===
            storeCode && existing.addressType === address.addressType
      );
      if (existingStoreIndex >= 0) {
        result[existingStoreIndex] = { ...result[existingStoreIndex], ...address };
        return result;
      }
      result.push(address);
      return result;
    }

    const fingerprint = getCustomerAddressFingerprint(address);
    if (!fingerprint) {
      result.push(address);
      return result;
    }

    const duplicateIndex = result.findIndex(
      existing => getCustomerAddressFingerprint(existing) === fingerprint
    );
    if (duplicateIndex < 0) {
      result.push(address);
      return result;
    }

    const existing = result[duplicateIndex];
    result[duplicateIndex] = Object.keys(address).reduce(
      (merged, key) => {
        const value = address[key as keyof CustomerAddressEntry];
        if (value !== undefined && value !== null && String(value).trim() !== "") {
          (merged as any)[key] = value;
        }
        return merged;
      },
      { ...existing, isDefault: existing.isDefault || address.isDefault }
    );
    return result;
  }, []);

  const defaultIndexes = new Map<CustomerAddressType, number>();
  deduplicated.forEach((address, index) => {
    const addressType = address.addressType || "mailing";
    if (address.isDefault && !defaultIndexes.has(addressType)) {
      defaultIndexes.set(addressType, index);
    }
  });
  if (!defaultIndexes.has("mailing")) defaultIndexes.set("mailing", 0);
  if (!defaultIndexes.has("billing")) {
    const billingIndex = deduplicated.findIndex(address => address.addressType === "billing");
    if (billingIndex >= 0) defaultIndexes.set("billing", billingIndex);
  }
  if (!defaultIndexes.has("shipping")) {
    const shippingIndex = deduplicated.findIndex(address => address.addressType === "shipping");
    if (shippingIndex >= 0) defaultIndexes.set("shipping", shippingIndex);
  }

  return deduplicated.map((address, index) => ({
    ...address,
    isDefault: index === defaultIndexes.get(address.addressType || "mailing"),
  }));
};

const INDIAN_STATE_CODES: Record<string, string> = {
  andhra: "37",
  arunachal: "12",
  assam: "18",
  bihar: "10",
  chhattisgarh: "22",
  goa: "30",
  gujarat: "24",
  haryana: "06",
  himachal: "02",
  jharkhand: "20",
  karnataka: "29",
  kerala: "32",
  madhya: "23",
  maharashtra: "27",
  manipur: "14",
  meghalaya: "17",
  mizoram: "15",
  nagaland: "13",
  odisha: "21",
  punjab: "03",
  rajasthan: "08",
  sikkim: "11",
  tamil: "33",
  telangana: "36",
  tripura: "16",
  uttar: "09",
  uttarakhand: "05",
  bengal: "19",
  delhi: "07",
  chandigarh: "04",
  puducherry: "34",
  puducheri: "34",
  ladakh: "38",
  lakshadweep: "31",
  jammu: "01",
  dadra: "26",
  daman: "25",
  andaman: "35",
};

const resolveStateCode = (address: CustomerAddressEntry): string => {
  if (address.stateCode?.trim()) return address.stateCode.trim().padStart(2, "0");
  const state = address.state.trim().toLowerCase();
  const match = Object.entries(INDIAN_STATE_CODES).find(([name]) => state.includes(name));
  return match?.[1] || "";
};

export const mergeCanonicalLocationsIntoAddresses = (
  addresses: unknown,
  deliveryLocations: any[] = [],
  billingLocations: any[] = [],
  fallback: Partial<CustomerAddressEntry> = {}
): CustomerAddressEntry[] => {
  const merged = normalizeMailingAddresses(addresses, fallback);
  const appendLocation = (
    location: any,
    addressType: CustomerAddressType,
    codeField: "shippingStoreCode" | "billingStoreCode"
  ) => {
    const locationCode =
      location.store_code ??
      location.storeCode ??
      location.billing_store_code ??
      location.billingStoreCode;
    if (!locationCode) return;
    const existingIndex = merged.findIndex(
      address =>
        address.id === location.id ||
        address[codeField] === locationCode ||
        (addressType === "shipping" && address.storeCode === locationCode)
    );
    const mapped: CustomerAddressEntry = {
      ...DEFAULT_MAILING_ADDRESS,
      id: location.id,
      code: location.id || String(merged.length + 1).padStart(3, "0"),
      addressType,
      locationName: location.location_name ?? location.locationName ?? "",
      contactPerson: location.contact_person ?? location.contactPerson ?? "",
      stateCode: location.state_code ?? location.stateCode ?? "",
      gstin: location.gstin ?? location.delivery_gstin ?? location.deliveryGstin ?? "",
      gstRegistrationId: location.gst_registration_id ?? location.gstRegistrationId ?? "",
      [codeField]: String(locationCode),
      storeCode: String(locationCode),
      shippingStoreCode:
        addressType === "shipping"
          ? String(locationCode)
          : (location.shipping_store_code ?? location.shippingStoreCode ?? ""),
      billingStoreCode:
        addressType === "billing"
          ? String(locationCode)
          : (location.billing_store_code ?? location.billingStoreCode ?? ""),
      address1: location.address_line1 ?? location.addressLine1 ?? "",
      address2: location.address_line2 ?? location.addressLine2 ?? "",
      city: location.city ?? "",
      postalCode: location.pincode ?? location.pin_code ?? location.pinCode ?? "",
      state: location.state ?? location.state_name ?? location.stateName ?? "",
      country: location.country ?? "India",
      mobilePhone: location.phone ?? location.contact_phone ?? location.contactPhone ?? "",
      email1: location.email ?? location.contact_email ?? location.contactEmail ?? "",
      isDefault: Boolean(location.is_default ?? location.isDefault),
    };
    if (existingIndex >= 0) {
      merged[existingIndex] = { ...merged[existingIndex], ...mapped };
    } else {
      merged.push(mapped);
    }
  };

  deliveryLocations.forEach(location => appendLocation(location, "shipping", "shippingStoreCode"));
  billingLocations.forEach(location => appendLocation(location, "billing", "billingStoreCode"));
  const populatedTypes = new Set(
    merged
      .filter(
        address =>
          address.id || address.storeCode || address.shippingStoreCode || address.billingStoreCode
      )
      .map(address => address.addressType || "mailing")
  );
  const withoutEmptyPlaceholders = merged.filter(address => {
    const type = address.addressType || "mailing";
    const hasContent = [
      address.address1,
      address.address2,
      address.address3,
      address.address4,
      address.address5,
      address.locality,
      address.postalCode,
    ].some(value => value.trim());
    return address.id || !populatedTypes.has(type) || hasContent;
  });
  return normalizeMailingAddresses(withoutEmptyPlaceholders, fallback);
};

export const getLocationIdsToDeactivate = (
  existingLocations: Array<{ id: string }>,
  knownAddressIds: Set<string>,
  submittedLocationIds: Set<string>
): string[] =>
  existingLocations
    .filter(location => knownAddressIds.has(location.id) && !submittedLocationIds.has(location.id))
    .map(location => location.id);

export const syncCanonicalCustomerLocations = async (
  customerId: string,
  addresses: CustomerAddressEntry[]
): Promise<CustomerAddressEntry[]> => {
  const [existingDelivery, existingBilling] = await Promise.all([
    apiFetchV1<any[]>(`/crm/customers/${customerId}/delivery-locations`),
    apiFetchV1<any[]>(`/crm/customers/${customerId}/billing-locations`),
  ]);
  const savedAddresses = addresses.map(address => ({ ...address }));
  const knownAddressIds = new Set(
    savedAddresses.map(address => address.id).filter((id): id is string => Boolean(id))
  );
  const submittedLocationIds = new Set<string>();
  const addressLine = (address: CustomerAddressEntry) =>
    [
      address.address1,
      address.address2,
      address.address3,
      address.address4,
      address.address5,
      address.locality,
    ]
      .map(value => value.trim())
      .filter(Boolean)
      .join(", ");
  const locationName = (address: CustomerAddressEntry, code: string) =>
    address.locationName?.trim() ||
    address.contactPerson?.trim() ||
    `${address.city || "Customer"} (${code})`;

  for (const address of savedAddresses) {
    const isBilling = address.addressType === "billing";
    const code = (isBilling
      ? address.billingStoreCode
      : address.shippingStoreCode || address.storeCode
    )
      ?.trim()
      .toUpperCase();
    if (!code) continue;

    const stateCode = resolveStateCode(address);
    if (
      !address.city.trim() ||
      !address.state.trim() ||
      !address.postalCode.trim() ||
      !stateCode ||
      !addressLine(address)
    ) {
      if (address.id) continue;
      throw new Error(
        `${isBilling ? "Billing" : "Delivery"} location ${code} needs a complete address, state, state code, and PIN code.`
      );
    }

    if (isBilling) {
      const existing = (existingBilling || []).find(
        location =>
          location.id === address.id ||
          String(location.billing_store_code ?? location.billingStoreCode).toUpperCase() === code
      );
      const payload = {
        billingStoreCode: code,
        locationName: locationName(address, code),
        addressLine1: addressLine(address),
        city: address.city.trim(),
        state: address.state.trim(),
        stateCode,
        pincode: address.postalCode.trim(),
        country: address.country || "India",
        gstRegistrationId: address.gstRegistrationId || undefined,
        gstin: address.gstin?.trim().toUpperCase() || undefined,
        contactPerson: address.contactPerson || undefined,
        phone: address.mobilePhone || address.officePhone || undefined,
        email: address.email1 || undefined,
        isDefault: address.isDefault,
      };
      const saved = existing
        ? await apiFetchV1<any>(`/crm/customers/${customerId}/billing-locations/${existing.id}`, {
            method: "PUT",
            body: payload,
          })
        : await apiFetchV1<any>(`/crm/customers/${customerId}/billing-locations`, {
            method: "POST",
            body: payload,
          });
      address.id = saved?.id || existing?.id;
      if (address.id) submittedLocationIds.add(address.id);
    } else {
      const existing = (existingDelivery || []).find(
        location =>
          location.id === address.id ||
          String(location.store_code ?? location.storeCode).toUpperCase() === code
      );
      const payload = {
        storeCode: code,
        locationName: locationName(address, code),
        addressLine1: addressLine(address),
        addressLine2: address.address2 || undefined,
        city: address.city.trim(),
        state: address.state.trim(),
        stateCode,
        pincode: address.postalCode.trim(),
        country: address.country || "India",
        gstRegistrationId: address.gstRegistrationId || undefined,
        gstin: address.gstin?.trim().toUpperCase() || undefined,
        contactPerson: address.contactPerson || undefined,
        phone: address.mobilePhone || address.officePhone || undefined,
        email: address.email1 || undefined,
        isDefault: address.isDefault,
      };
      const saved = existing
        ? await apiFetchV1<any>(
            `/crm/customers/${customerId}/delivery-locations/${existing.id}`,
            { method: "PUT", body: payload }
          )
        : await apiFetchV1<any>(`/crm/customers/${customerId}/delivery-locations`, {
            method: "POST",
            body: payload,
          });
      address.id = saved?.id || existing?.id;
      if (address.id) submittedLocationIds.add(address.id);
    }
  }

  const deliveryIdsToDeactivate = getLocationIdsToDeactivate(
    existingDelivery || [],
    knownAddressIds,
    submittedLocationIds
  );
  const billingIdsToDeactivate = getLocationIdsToDeactivate(
    existingBilling || [],
    knownAddressIds,
    submittedLocationIds
  );

  await Promise.all([
    ...deliveryIdsToDeactivate.map(locationId =>
      apiFetchV1(`/crm/customers/${customerId}/delivery-locations/${locationId}`, {
        method: "DELETE",
      })
    ),
    ...billingIdsToDeactivate.map(locationId =>
      apiFetchV1(`/crm/customers/${customerId}/billing-locations/${locationId}`, {
        method: "DELETE",
      })
    ),
  ]);

  return savedAddresses;
};

export const SEED_CUSTOMERS: RetailCustomerRecord[] = [
  {
    id: "cust-rrl-192b561d",
    code: "RRL-001",
    name: "Reliance Retail Limited",
    priceGroup: "CORP#Standard Corporate",
    phone: "9820098200",
    email: "billing@relianceretail.com",
    religion: "Hindu",
    ethnicity: "Asian",
    ageGroup: ">=20 - <35",
    profession: "Corporate Enterprise",
    customerType: "Corporate",
    profileNotes:
      "Authoritative Enterprise Corporate Customer with multiple delivery and billing locations.",
    companyCode: "001",
    environment: "Corporate",
    flatFileFormat: "GUI with Delimiter Format",
    storeCode: "",
    billingStoreCode: "BILL-A",
    shippingStoreCode: "",
    isTaxInclusive: true,
    pricingBasis: "MRP",
    allowPromotionsOnRate: false,
    delimiter: ";",
    buyingFactor: 1.0,
    sellingFactor: 1.0,
    mailingAddresses: createDefaultAddressSet(),
    isDependant: false,
    showChildCustomersInBilling: false,
    show_child_customers_in_billing: false,
    primaryAccountCode: "",
    primaryAccountName: "",
    applyParentMailingInfo: false,
    dependants: [],
    gender: "Female",
    dateOfBirth: "",
    isMarried: false,
    weddingAnniversary: "",
    loyaltyPgmId: "024",
    loyaltyPgmCode: "DSC",
    loyaltyTier: "Standard",
    loyaltyPointsBalance: 0,
    paymentCategory: "CASH",
    paymentTerm: "Net 45 Days",
    creditLimit: 100000,
    creditDays: 45,
    creditUsed: 0,
    transportMode: "By-Road",
    transportCode: "VRL",
    transitDays: 2,
    bankCode: "HDFC000123",
    bankLocation: "Mumbai Bandra Kurla",
    retailFactor: 1.0,
    dealerFactor: 0.85,
    destinationTaxType: "318#GST_RETAIL",
    allowCashBill: true,
    allowDcGen: true,
    allowCreditInvoice: true,
    allowMiscIssue: false,
    allowMiscReceipts: true,
    lstNumber: "LST-001",
    lstDate: "",
    cstNumber: "CST-001",
    cstDate: "",
    gstin: "27AAACR1921R1Z5",
    panNumber: "ABCDE1234F",
    isPreSaleFormApplicable: false,
    preSaleFormName: "",
    isPostSaleFormApplicable: false,
    postSaleFormName: "",
    status: "Active",
    createdAt: "2026-01-10",
    updatedAt: "2026-09-17",
  },
  {
    id: "cust-2",
    code: "CUST-002",
    name: "Rajesh Ramachandran",
    priceGroup: "VIP#Platinum Retail",
    phone: "9845520002",
    email: "rajesh.r@smriti.net",
    religion: "Hindu",
    ethnicity: "Asian",
    ageGroup: ">=45 - <60",
    profession: "Chief Architect",
    customerType: "VIP",
    profileNotes: "Prefers formal brogues and semi-annual bulk corporate purchases.",
    companyCode: "001",
    environment: "Retail",
    flatFileFormat: "GUI with Delimiter Format",
    storeCode: "",
    billingStoreCode: "",
    shippingStoreCode: "",
    isTaxInclusive: true,
    delimiter: ";",
    buyingFactor: 1.0,
    sellingFactor: 1.0,
    mailingAddresses: createDefaultAddressSet().map((address, index) =>
      index === 0
        ? {
            ...address,
            contactPerson: "Rajesh Ramachandran",
            locality: "Indiranagar",
            city: "Bangalore",
            postalCode: "560038",
          }
        : address
    ),
    isDependant: false,
    primaryAccountCode: "",
    primaryAccountName: "",
    applyParentMailingInfo: false,
    dependants: [],
    gender: "Male",
    dateOfBirth: "1978-08-22",
    isMarried: true,
    weddingAnniversary: "2004-02-14",
    loyaltyPgmId: "024",
    loyaltyPgmCode: "DSC",
    loyaltyTier: "Platinum",
    loyaltyPointsBalance: 3820,
    paymentCategory: "CARD",
    paymentTerm: "Net 15 Days",
    creditLimit: 100000,
    creditDays: 45,
    creditUsed: 35000,
    transportMode: "Express Courier",
    transportCode: "BLUE DART",
    transitDays: 1,
    bankCode: "ICIC0000456",
    bankLocation: "MG Road, Bangalore",
    retailFactor: 1.0,
    dealerFactor: 0.8,
    destinationTaxType: "318#GST_RETAIL",
    allowCashBill: true,
    allowDcGen: true,
    allowCreditInvoice: true,
    allowMiscIssue: true,
    allowMiscReceipts: true,
    lstNumber: "",
    lstDate: "",
    cstNumber: "",
    cstDate: "",
    gstin: "29AABCR4455P1ZX",
    panNumber: "ABCPR4455P",
    isPreSaleFormApplicable: false,
    preSaleFormName: "",
    isPostSaleFormApplicable: false,
    postSaleFormName: "",
    status: "Active",
    createdAt: "2026-02-15",
    updatedAt: "2026-08-21",
  },
];

export const createEmptyCustomer = (newCodeNumber: number): RetailCustomerRecord => ({
  id: `cust-draft-${Date.now()}`,
  code: `CUST-${String(newCodeNumber).padStart(3, "0")}`,
  name: "",
  // priceGroup will be overridden by the first available group loaded from /api/v1/customer-price-groups
  priceGroup: "",
  phone: "",
  email: "",
  customerGroupId: "CG-Retail",
  customer_group_id: "CG-Retail",
  religion: "Hindu",
  ethnicity: "Asian",
  ageGroup: ">=20 - <35",
  profession: "",
  customerType: "Retail",
  profileNotes: "",
  companyCode: "001",
  environment: "Retail",
  flatFileFormat: "GUI with Delimiter Format",
  storeCode: "",
  billingStoreCode: "",
  shippingStoreCode: "",
  isTaxInclusive: true,
  delimiter: ";",
  buyingFactor: 1.0,
  sellingFactor: 1.0,
  mailingAddresses: createDefaultAddressSet().map((address, index) => ({
    ...address,
    contactPerson: "",
    city: index === 0 ? "Gorakhpur" : address.city,
    state: index === 0 ? "Uttar Pradesh" : address.state,
    addressType: index === 0 ? "mailing" : address.addressType,
    isDefault: index === 0,
  })),
  isDependant: false,
  showChildCustomersInBilling: false,
  show_child_customers_in_billing: false,
  primaryAccountCode: "",
  primaryAccountName: "",
  applyParentMailingInfo: false,
  dependants: [],
  gender: "Female",
  dateOfBirth: "",
  isMarried: false,
  weddingAnniversary: "",
  // loyaltyPgmId/Code intentionally left blank — assigned when customer enrolls in a program
  loyaltyPgmId: "",
  loyaltyPgmCode: "",
  loyaltyTier: "Standard",
  loyaltyPointsBalance: 0,
  paymentCategory: "CASH",
  paymentTerm: "Policy Not Configured",
  creditLimit: 0,
  creditDays: 0,
  creditUsed: 0,
  transportMode: "By-Road",
  transportCode: "VRL",
  transitDays: 2,
  bankCode: "",
  bankLocation: "",
  retailFactor: 1.0,
  dealerFactor: 0.85,
  destinationTaxType: "318#GST_RETAIL",
  allowCashBill: true,
  allowDcGen: false,
  allowCreditInvoice: true,
  allowMiscIssue: false,
  allowMiscReceipts: true,
  lstNumber: "",
  lstDate: "",
  cstNumber: "",
  cstDate: "",
  gstin: "",
  panNumber: "",
  isPreSaleFormApplicable: false,
  preSaleFormName: "",
  isPostSaleFormApplicable: false,
  postSaleFormName: "",
  status: "Active",
  createdAt: new Date().toISOString().split("T")[0],
  updatedAt: new Date().toISOString().split("T")[0],
});

export function mapBackendCustomerToRecord(bCust: any): RetailCustomerRecord {
  // Classification derivation from canonical backend fields
  const grpId = bCust.customerGroupId ?? bCust.customer_group_id ?? "";
  const tagList = Array.isArray(bCust.tags) ? bCust.tags : [];
  const isCorp =
    grpId === "CG-Corporate" || tagList.includes("Corporate") || tagList.includes("B2B");
  const isVIP = grpId === "CG-LargeRetail" || tagList.includes("VIP");
  const isWholesale = grpId === "CG-Wholesale" || tagList.includes("Wholesale");
  const isDist = grpId === "CG-Distribution" || tagList.includes("Distribution");

  // Determine customerType: respect explicit backend value if provided, else derive
  const derivedCustomerType =
    bCust.customer_type ||
    bCust.customerType ||
    (isCorp
      ? "Corporate"
      : isVIP
        ? "VIP"
        : isWholesale
          ? "Wholesale"
          : isDist
            ? "Distribution"
            : "Retail");

  // Determine environment: respect explicit backend value if provided, else derive from type
  const derivedEnvironment =
    bCust.environment ||
    (derivedCustomerType === "Corporate" ||
    derivedCustomerType === "Wholesale" ||
    derivedCustomerType === "Distribution"
      ? "Corporate"
      : "Retail");

  // Determine priceGroup: respect explicit backend value if provided, else derive
  const derivedPriceGroup =
    bCust.price_group ||
    bCust.priceGroup ||
    (isCorp
      ? "CORP#Standard Corporate"
      : isVIP
        ? "VIP#Platinum Retail"
        : "TI#Tech Infotech Ltd");

  // Normalize fields using API DTO aliases (camelCase) and raw model fields (snake_case)
  const rawGstin = bCust.gstNumber ?? bCust.gst_number ?? bCust.gstin;
  const rawLimit = bCust.creditLimit ?? bCust.credit_limit;
  const rawDays = bCust.creditDays ?? bCust.credit_days;
  const rawTerm = bCust.paymentTerm ?? bCust.payment_term;

  const normalizedGstin =
    rawGstin !== undefined && rawGstin !== null ? String(rawGstin).trim() : "";
  const normalizedLimit =
    rawLimit !== undefined && rawLimit !== null ? Number(rawLimit) : 0;
  const normalizedDays = rawDays !== undefined && rawDays !== null ? Number(rawDays) : 0;
  const normalizedTerm =
    rawTerm !== undefined && rawTerm !== null && String(rawTerm).trim() !== ""
      ? String(rawTerm).trim()
      : rawDays !== undefined && rawDays !== null && Number(rawDays) > 0
        ? `Net ${rawDays}`
        : "Policy Not Configured";

  const resolvedGroupId =
    grpId || (isCorp ? "CG-Corporate" : isVIP ? "CG-LargeRetail" : "CG-Retail");

  return {
    id: bCust.id || `cust-${Date.now()}`,
    code: bCust.code || bCust.id || "CUST-001",
    name: bCust.name || "",
    parentCustomerId: bCust.parent_customer_id || bCust.parentCustomerId || "",
    priceGroup: derivedPriceGroup,
    customerGroupId: resolvedGroupId,
    customer_group_id: resolvedGroupId,
    phone: bCust.mobile || bCust.phone || "",
    email: bCust.email || "",
    religion: bCust.religion || "Hindu",
    ethnicity: bCust.ethnicity || "Asian",
    ageGroup: bCust.age_group || bCust.ageGroup || ">=20 - <35",
    profession: bCust.profession || "",
    customerType: derivedCustomerType,
    profileNotes: bCust.profile_notes || bCust.profileNotes || "",
    companyCode: bCust.company_code || bCust.companyCode || "001",
    environment: derivedEnvironment,
    flatFileFormat: bCust.flat_file_format || bCust.flatFileFormat || "GUI with Delimiter Format",
    storeCode: bCust.store_code ?? bCust.storeCode ?? "",
    billingStoreCode: bCust.billing_store_code ?? bCust.billingStoreCode ?? "",
    shippingStoreCode: bCust.shipping_store_code ?? bCust.shippingStoreCode ?? "",
    isTaxInclusive: bCust.is_tax_inclusive ?? bCust.isTaxInclusive ?? true,
    is_tax_inclusive: bCust.is_tax_inclusive ?? bCust.isTaxInclusive ?? true,
    pricingBasis: (bCust.pricing_basis || bCust.pricingBasis || "MRP") as "MRP" | "RATE",
    pricing_basis: (bCust.pricing_basis || bCust.pricingBasis || "MRP") as "MRP" | "RATE",
    allowPromotionsOnRate: Boolean(
      bCust.allow_promotions_on_rate ?? bCust.allowPromotionsOnRate ?? false
    ),
    allow_promotions_on_rate: Boolean(
      bCust.allow_promotions_on_rate ?? bCust.allowPromotionsOnRate ?? false
    ),
    delimiter: bCust.delimiter || ";",
    buyingFactor: Number(bCust.buying_factor ?? 1.0),
    sellingFactor: Number(bCust.selling_factor ?? 1.0),
    mailingAddresses: mergeCanonicalLocationsIntoAddresses(
      bCust.mailing_addresses || bCust.mailingAddresses,
      bCust.delivery_locations || bCust.deliveryLocations || [],
      bCust.billing_locations || bCust.billingLocations || [],
      {
        mobilePhone: bCust.mobile || bCust.phone || "",
        email1: bCust.email || "",
      }
    ),
    isDependant: bCust.is_dependant ?? bCust.isDependant ?? false,
    parentShowChildCustomersInBilling:
      bCust.parent_show_child_customers_in_billing ??
      bCust.parentShowChildCustomersInBilling ??
      null,
    showChildCustomersInBilling:
      bCust.show_child_customers_in_billing ?? bCust.showChildCustomersInBilling ?? false,
    show_child_customers_in_billing:
      bCust.show_child_customers_in_billing ?? bCust.showChildCustomersInBilling ?? false,
    primaryAccountCode: bCust.primary_account_code || bCust.primaryAccountCode || "",
    primaryAccountName: bCust.primary_account_name || bCust.primaryAccountName || "",
    applyParentMailingInfo: bCust.apply_parent_mailing_info ?? false,
    dependants: bCust.dependants || [],
    gender: bCust.gender || "Female",
    dateOfBirth: bCust.date_of_birth || "",
    isMarried: bCust.is_married ?? false,
    weddingAnniversary: bCust.wedding_anniversary || "",
    // loyaltyPgmId/Code: respect backend value; do NOT fall back to hardcoded defaults
    loyaltyPgmId: bCust.loyalty_pgm_id || bCust.loyaltyPgmId || "",
    loyaltyPgmCode: bCust.loyalty_pgm_code || bCust.loyaltyPgmCode || "",
    loyaltyTier: bCust.loyalty_tier || bCust.loyaltyTier || "Standard",
    loyaltyPointsBalance: Number(bCust.loyalty_points_balance || 0),
    paymentCategory: bCust.payment_category || bCust.paymentCategory || "CASH",
    paymentTerm: normalizedTerm,
    defaultSalesChannel: bCust.default_sales_channel ?? bCust.defaultSalesChannel ?? null,
    requirePoNumber: bCust.require_po_number ?? bCust.requirePoNumber ?? null,
    creditLimit: normalizedLimit,
    creditDays: normalizedDays,
    creditUsed: Number(bCust.outstanding ?? bCust.credit_used ?? bCust.creditUsed ?? 0),
    transportMode: bCust.transport_mode || "By-Road",
    transportCode: bCust.transport_code || "VRL",
    transitDays: Number(bCust.transit_days || 2),
    bankCode: bCust.bank_code || "",
    bankLocation: bCust.bank_location || "",
    retailFactor: Number(bCust.retail_factor || 1.0),
    dealerFactor: Number(bCust.dealer_factor || 0.85),
    destinationTaxType: bCust.destination_tax_type || "318#GST_RETAIL",
    allowCashBill: bCust.allow_cash_bill ?? true,
    allowDcGen: bCust.allow_dc_gen ?? false,
    allowCreditInvoice: bCust.allow_credit_invoice ?? true,
    allowMiscIssue: bCust.allow_misc_issue ?? false,
    allowMiscReceipts: bCust.allow_misc_receipts ?? true,
    lstNumber: bCust.lst_number || "",
    lstDate: bCust.lst_date || "",
    cstNumber: bCust.cst_number || "",
    cstDate: bCust.cst_date || "",
    gstin: normalizedGstin,
    panNumber: bCust.pan_number || "",
    isPreSaleFormApplicable: bCust.is_pre_sale_form_applicable ?? false,
    preSaleFormName: bCust.pre_sale_form_name || "",
    isPostSaleFormApplicable: bCust.is_post_sale_form_applicable ?? false,
    postSaleFormName: bCust.post_sale_form_name || "",
    status: bCust.status || "Active",
    createdAt: bCust.created_date || bCust.created_at || new Date().toISOString().split("T")[0],
    updatedAt: bCust.updated_at || bCust.modified_at || new Date().toISOString().split("T")[0],
  };
}
