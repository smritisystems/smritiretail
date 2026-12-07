"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.25.1
Created      : 2026-08-18
Modified     : 2026-10-04
Copyright    : (c) SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import asyncio
import json
import os
from sqlalchemy import select
try:
    from app.db.session import async_session
    import app.models.role
    import app.models.auth
    import app.models.tenant
    import app.models.user_assignment
    import app.models.company_registry
    from app.models.auth import User, UserRole
    from app.models.role import Role
    from app.models.tenant import Company, Branch
    from app.models.company_registry import CompanyDatabaseRegistry
    from app.models.user_assignment import UserCompanyAssignment, UserBranchAssignment
    from app.core.security import hash_password
except ImportError:
    from backend.app.db.session import async_session
    import backend.app.models.role
    import backend.app.models.auth
    import backend.app.models.tenant
    import backend.app.models.user_assignment
    import backend.app.models.company_registry
    from backend.app.models.auth import User, UserRole
    from backend.app.models.role import Role
    from backend.app.models.tenant import Company, Branch
    from backend.app.models.company_registry import CompanyDatabaseRegistry
    from backend.app.models.user_assignment import UserCompanyAssignment, UserBranchAssignment
    from backend.app.core.security import hash_password


async def seed():
    async with async_session() as db:
        # 0. Ensure default system roles exist
        # R-3 Option B (Phase 1E, 2026-10-04): SALES_EXECUTIVE is intentionally seeded here
        # as role-sales_executive (id="role-sales_executive", permissions=["*"], is_system=True).
        # This is an enum-alias seed artifact -- it does NOT correspond to a UserRole enum value.
        # The canonical operational RBAC role for sales staff is role-sales-executive (scoped perms)
        # seeded by Alembic migration v1335. No active users are assigned to role-sales_executive.
        # Decision: OPTION B -- retain both roles, formally documented. Do not rename or delete.
        for r_name in ["SYSADMIN", "ADMIN", "MANAGER", "CASHIER", "SALES_EXECUTIVE"]:
            r_id = f"role-{r_name.lower()}"
            r = await db.get(Role, r_id)
            if not r:
                r = Role(
                    id=r_id,
                    name=r_name,
                    description=f"{r_name} role",
                    permissions_json=json.dumps(["*"]),
                    is_active=True,
                    is_system=True,
                )
                db.add(r)
        await db.flush()

        # 1. Multiple Enterprise Companies with Branches & READY Registries
        # Primary company is driven by environment variables set during installation.
        # Falls back to demo defaults if not configured.
        _primary_name   = os.environ.get("SMRITI_COMPANY_NAME",  "").strip() or "My Retail Store"
        _primary_code   = os.environ.get("SMRITI_COMPANY_CODE",  "").strip() or "COMP-001"
        _primary_gst    = os.environ.get("SMRITI_COMPANY_GST",   "").strip() or ""
        _branch_name    = os.environ.get("SMRITI_BRANCH_NAME",   "").strip() or "Main Branch"
        _branch_code    = os.environ.get("SMRITI_BRANCH_CODE",   "").strip() or "MAIN"

        enterprise_companies = [
            {
                "id": "COMP-001",
                "name": _primary_name,
                "gst_number": _primary_gst,
                "db_name": "smriti001",
                "branches": [
                    {"id": "BR-MAIN-001", "name": _branch_name, "code": _branch_code},
                ]
            },
            {
                "id": "COMP-002",
                "name": "SMRITI Fashion & Lifestyle Hub",
                "gst_number": "27AABCS1429B1ZB",
                "db_name": "smriti002",
                "branches": [
                    {"id": "BR-BND-001", "name": "Bandra Flagship Store", "code": "BANDRA-01"},
                    {"id": "BR-BKC-001", "name": "BKC Boutique Mall", "code": "BKC-01"},
                ]
            },
            {
                "id": "COMP-003",
                "name": "SMRITI Electronics & Digital Hyperstore",
                "gst_number": "27AABCS9988C1ZC",
                "db_name": "smriti003",
                "branches": [
                    {"id": "BR-ADH-001", "name": "Andheri Mega Superstore", "code": "ANDHERI-01"},
                    {"id": "BR-THN-001", "name": "Thane Central Experience Center", "code": "THANE-01"},
                ]
            },
        ]

        for comp_def in enterprise_companies:
            # Company
            comp = await db.get(Company, comp_def["id"])
            if not comp:
                comp = Company(
                    id=comp_def["id"],
                    name=comp_def["name"],
                    gst_number=comp_def["gst_number"],
                    is_active=True,
                )
                db.add(comp)
            else:
                comp.name = comp_def["name"]
                comp.gst_number = comp_def["gst_number"]
                comp.is_active = True

            # Database Registry (READY)
            reg = await db.get(CompanyDatabaseRegistry, comp_def["id"])
            if not reg:
                reg = CompanyDatabaseRegistry(
                    company_id=comp_def["id"],
                    database_id=f"db-{comp_def['id'].lower()}",
                    database_name=comp_def["db_name"],
                    status="READY",
                )
                db.add(reg)
            else:
                reg.status = "READY"
                reg.database_name = comp_def["db_name"]

            # Branches
            for br_def in comp_def["branches"]:
                res_br = await db.execute(
                    select(Branch).where(
                        (Branch.id == br_def["id"]) | (Branch.code == br_def["code"])
                    )
                )
                br = res_br.scalars().first()
                if not br:
                    br = Branch(
                        id=br_def["id"],
                        company_id=comp_def["id"],
                        name=br_def["name"],
                        code=br_def["code"],
                        is_active=True,
                    )
                    db.add(br)
                else:
                    br.name = br_def["name"]
                    br.code = br_def["code"]
                    br.company_id = comp_def["id"]
                    br.is_active = True

        await db.flush()

        # 2. Users: admin, sysadmin, manager, cashier with standard hashes
        # Admin credentials driven by installer env vars (fallback to defaults)
        _admin_uname = os.environ.get("SMRITI_ADMIN_USERNAME", "").strip() or "admin"
        _admin_email = os.environ.get("SMRITI_ADMIN_EMAIL",    "").strip() or "admin@smritibooks.com"
        _admin_pwd   = os.environ.get("SMRITI_ADMIN_PASSWORD", "").strip() or "Admin@123"

        users_to_seed = [
            (_admin_uname, "usr-admin", _admin_email, _admin_pwd, UserRole.SYSADMIN, "role-sysadmin", None, None),
            ("sysadmin", "usr-sysadmin-direct", "sysadmin_direct@smritibooks.com", "Admin@123", UserRole.SYSADMIN, "role-sysadmin", None, None),
            ("usr_sysadmin", "usr-sysadmin", "sysadmin@smritibooks.com", "Admin@123", UserRole.SYSADMIN, "role-sysadmin", None, None),
            ("usr_super", "usr-super", "super@smritibooks.com", "Admin@123", UserRole.SYSADMIN, "role-sysadmin", None, None),
            ("manager", "usr-manager-direct", "manager@smritibooks.com", "Manager@123", UserRole.MANAGER, "role-manager", "COMP-001", "BR-MAIN-001"),
            ("usr_manager", "usr-manager", "usr_manager@smritibooks.com", "Manager@123", UserRole.MANAGER, "role-manager", "COMP-001", "BR-MAIN-001"),
            ("usr_store_manager_a", "usr-store-manager-a", "store_mgr_a@smritibooks.com", "Manager@123", UserRole.MANAGER, "role-manager", "COMP-001", "BR-MAIN-001"),
            ("cashier", "usr-cashier-direct", "cashier@smritibooks.com", "Cashier@123", UserRole.CASHIER, "role-cashier", "COMP-001", "BR-MAIN-001"),
            ("usr_cashier", "usr-cashier", "usr_cashier@smritibooks.com", "Cashier@123", UserRole.CASHIER, "role-cashier", "COMP-001", "BR-MAIN-001"),
        ]

        for uname, target_id, email, pwd, role_enum, role_id, comp_id, target_branch_code in users_to_seed:
            
            # Resolve actual branch ID in database
            actual_branch_id = None
            if comp_id:
                res_b = await db.execute(
                    select(Branch).where(
                        (Branch.company_id == comp_id) & 
                        ((Branch.id == target_branch_code) | (Branch.code == target_branch_code) | (Branch.code == "MAIN") | (Branch.id == "MAIN"))
                    )
                )
                b_match = res_b.scalars().first()
                if b_match:
                    actual_branch_id = b_match.id

            res = await db.execute(
                select(User).where((User.username == uname) | (User.id == target_id))
            )
            u = res.scalars().first()
            if not u:
                u = User(
                    id=target_id,
                    username=uname,
                    email=email,
                    hashed_password=hash_password(pwd),
                    role=role_enum,
                    role_id=role_id,
                    is_active=True,
                    is_deleted=False,
                    company_id=comp_id,
                    branch_id=actual_branch_id,
                    status="Active",
                )
                db.add(u)
                await db.flush()
            else:
                u.username = uname
                u.email = email
                u.hashed_password = hash_password(pwd)
                u.role = role_enum
                u.role_id = role_id
                u.is_active = True
                u.is_deleted = False
                u.status = "Active"
                if comp_id:
                    u.company_id = comp_id
                u.branch_id = actual_branch_id

            # Assign all 3 companies to sysadmin roles, and COMP-001 to manager and cashier
            target_comps = ["COMP-001", "COMP-002", "COMP-003"] if role_enum == UserRole.SYSADMIN else ["COMP-001"]
            for target_c in target_comps:
                res_uca = await db.execute(
                    select(UserCompanyAssignment).where(
                        UserCompanyAssignment.user_id == u.id,
                        UserCompanyAssignment.company_id == target_c,
                    )
                )
                if not res_uca.scalars().first():
                    db.add(
                        UserCompanyAssignment(
                            id=f"uca-{u.id}-{target_c.lower()}",
                            user_id=u.id,
                            company_id=target_c,
                            is_default=(target_c == "COMP-001"),
                            is_active=True,
                            is_deleted=False,
                        )
                    )

        # Commit baseline roles, enterprise companies, and users to control plane
        await db.commit()

        # 3. Seed baseline customer groups and active customers for billing
        try:
            from app.models.crm import (
                Customer,
                CustomerBillingLocation,
                CustomerDeliveryLocation,
                CustomerGSTRegistration,
                CustomerGroup,
            )
            from app.models.inventory import Product
        except ImportError:
            from backend.app.models.crm import (
                Customer,
                CustomerBillingLocation,
                CustomerDeliveryLocation,
                CustomerGSTRegistration,
                CustomerGroup,
            )
            from backend.app.models.inventory import Product

        # 3. Seed baseline customer groups and active customers for billing
        try:
            from app.models.crm import (
                Customer,
                CustomerBillingLocation,
                CustomerDeliveryLocation,
                CustomerGSTRegistration,
                CustomerGroup,
            )
            from app.models.inventory import Product
            from app.db.session import get_company_sessionmaker
        except ImportError:
            from backend.app.models.crm import (
                Customer,
                CustomerBillingLocation,
                CustomerDeliveryLocation,
                CustomerGSTRegistration,
                CustomerGroup,
            )
            from backend.app.models.inventory import Product
            from backend.app.db.session import get_company_sessionmaker

        async def _seed_crm_data(target_session, comp_id="COMP-001"):
            cg_retail = await target_session.get(CustomerGroup, "CG-Retail")
            if not cg_retail:
                cg_retail = CustomerGroup(
                    id="CG-Retail",
                    name="Retail Clients",
                    credit_limit=100000.00,
                    credit_days=30,
                    company_id=comp_id,
                    branch_id=None
                )
                target_session.add(cg_retail)

            cg_corp = await target_session.get(CustomerGroup, "CG-Corporate")
            if not cg_corp:
                cg_corp = CustomerGroup(
                    id="CG-Corporate",
                    name="Corporate Clients",
                    credit_limit=500000.00,
                    credit_days=60,
                    company_id=comp_id,
                    branch_id=None
                )
                target_session.add(cg_corp)

            cg_large = await target_session.get(CustomerGroup, "CG-LargeRetail")
            if not cg_large:
                cg_large = CustomerGroup(
                    id="CG-LargeRetail",
                    name="Large-Format Retail",
                    credit_limit=1000000.00,
                    credit_days=90,
                    company_id=comp_id,
                    branch_id=None
                )
                target_session.add(cg_large)
            await target_session.flush()

            baseline_customers = [
                {
                    "id": "CUST-001",
                    "code": "CUST-001",
                    "name": "Reliance Retail Limited",
                    "mobile": "9822334455",
                    "email": "operations@relianceretail.com",
                    "gst_number": "29AABCR1718E1ZL",
                    "customer_group_id": "CG-LargeRetail",
                    "outstanding": 180000.00,
                    "company_id": comp_id,
                    "branch_id": None
                },
                {
                    "id": "CUST-002",
                    "code": "CUST-002",
                    "name": "Shoppers Stop Ltd",
                    "mobile": "9833445566",
                    "email": "billing@shoppersstop.com",
                    "gst_number": "27AAACS4321E1Z2",
                    "customer_group_id": "CG-LargeRetail",
                    "outstanding": 250000.00,
                    "company_id": comp_id,
                    "branch_id": None
                },
                {
                    "id": "CUST-003",
                    "code": "CUST-003",
                    "name": "Lifestyle International",
                    "mobile": "9844556677",
                    "email": "accounts@lifestylestores.com",
                    "gst_number": "27AAACL5678A1Z3",
                    "customer_group_id": "CG-Corporate",
                    "outstanding": 120000.00,
                    "company_id": comp_id,
                    "branch_id": None
                },
                {
                    "id": "CUST-WALKIN",
                    "code": "WALK-IN",
                    "name": "Walk-In / Cash Customer",
                    "mobile": "9999999999",
                    "customer_group_id": "CG-Retail",
                    "outstanding": 0.00,
                    "company_id": comp_id,
                    "branch_id": None
                }
            ]

            for cust_data in baseline_customers:
                c = await target_session.get(Customer, cust_data["id"])
                if not c:
                    c = Customer(**cust_data)
                    target_session.add(c)
                else:
                    for k, v in cust_data.items():
                        setattr(c, k, v)
            await target_session.commit()

            gst = (
                await target_session.execute(
                    select(CustomerGSTRegistration).where(
                        CustomerGSTRegistration.customer_id == "CUST-003",
                        CustomerGSTRegistration.gstin == "27AAACL5678A1Z3",
                        CustomerGSTRegistration.is_deleted == False,
                    )
                )
            ).scalars().first()
            if not gst:
                gst = CustomerGSTRegistration(
                    id="CGR-CUST-003-27",
                    customer_id="CUST-003",
                    company_id=comp_id,
                    gstin="27AAACL5678A1Z3",
                    state_name="Maharashtra",
                    state_code="27",
                    registration_type="REGULAR",
                    is_primary=True,
                    status="ACTIVE",
                    is_active=True,
                    is_deleted=False,
                )
                target_session.add(gst)
                await target_session.flush()

            delivery = (
                await target_session.execute(
                    select(CustomerDeliveryLocation).where(
                        CustomerDeliveryLocation.customer_id == "CUST-003",
                        CustomerDeliveryLocation.store_code == "LIF-BLR-001",
                        CustomerDeliveryLocation.is_deleted == False,
                    )
                )
            ).scalars().first()
            if not delivery:
                target_session.add(CustomerDeliveryLocation(
                    id="CDL-CUST-003-BLR",
                    customer_id="CUST-003",
                    company_id=comp_id,
                    store_code="LIF-BLR-001",
                    location_name="Lifestyle Bangalore Store",
                    address_line1="Bangalore Central",
                    city="Bangalore",
                    state="Karnataka",
                    state_code="29",
                    pincode="560027",
                    country="India",
                    gst_registration_id=gst.id,
                    gstin=None,
                    is_default=True,
                    status="ACTIVE",
                    is_active=True,
                    is_deleted=False,
                ))

            billing = (
                await target_session.execute(
                    select(CustomerBillingLocation).where(
                        CustomerBillingLocation.customer_id == "CUST-003",
                        CustomerBillingLocation.billing_store_code == "LIF-BLR-BILL",
                        CustomerBillingLocation.is_deleted == False,
                    )
                )
            ).scalars().first()
            if not billing:
                target_session.add(CustomerBillingLocation(
                    id="CBL-CUST-003-BLR",
                    customer_id="CUST-003",
                    company_id=comp_id,
                    billing_store_code="LIF-BLR-BILL",
                    location_name="Lifestyle Bangalore Accounts",
                    address_line1="Bangalore Central",
                    city="Bangalore",
                    state="Karnataka",
                    state_code="29",
                    pincode="560027",
                    country="India",
                    gst_registration_id=gst.id,
                    gstin=None,
                    contact_person="Lifestyle Accounts",
                    phone="9844556677",
                    email="accounts@lifestylestores.com",
                    is_default=True,
                    status="ACTIVE",
                    is_active=True,
                    is_deleted=False,
                ))

            product = await target_session.get(Product, "PROD-UAT-B2B-001")
            if not product:
                target_session.add(Product(
                    id="PROD-UAT-B2B-001",
                    company_id=comp_id,
                    code="UAT-B2B-001",
                    sku="UAT-B2B-001",
                    barcode="8900000000001",
                    name="UAT Corporate Cotton Shirt",
                    category="Apparel",
                    brand="SMRITI",
                    color="Blue",
                    size="M",
                    style_code="UAT-SHIRT-001",
                    price=1200,
                    mrp=1500,
                    buying_price=800,
                    cost_price=800,
                    stock=100,
                    gst_percentage=18,
                    hsn_code="6203",
                    workflow_status="Approved",
                    is_active=True,
                    is_deleted=False,
                ))

            # 4. Seed default POS Terminal Profiles (Installation baseline)
            try:
                from app.models.pos import CashRegister
                from app.models.tenant import Branch
            except ImportError:
                from backend.app.models.pos import CashRegister
                from backend.app.models.tenant import Branch

            primary_branch = (
                await target_session.execute(
                    select(Branch).where(
                        Branch.company_id == comp_id,
                        Branch.is_deleted == False,
                    )
                )
            ).scalars().first()
            actual_br_id = primary_branch.id if primary_branch else None

            reg1 = await target_session.get(CashRegister, "PROF-DEFAULT-REG01")
            if not reg1:
                target_session.add(CashRegister(
                    id="PROF-DEFAULT-REG01",
                    name="Counter 01 - Express Billing",
                    code="REG-01",
                    cashier="EMP001 - John Doe",
                    warehouse="Main Store",
                    notes="Default installation counter with high-speed POS billing, thermal printer, and barcode scanner.",
                    is_locked=False,
                    is_active=True,
                    is_deleted=False,
                    company_id=comp_id,
                    branch_id=actual_br_id,
                ))
            else:
                reg1.company_id = comp_id
                reg1.branch_id = actual_br_id
                reg1.is_active = True
                reg1.is_deleted = False

            reg2 = await target_session.get(CashRegister, "PROF-DEFAULT-REG02")
            if not reg2:
                target_session.add(CashRegister(
                    id="PROF-DEFAULT-REG02",
                    name="Counter 02 - Standard Checkout",
                    code="REG-02",
                    cashier="EMP002 - Jane Smith",
                    warehouse="Main Store",
                    notes="Secondary standard checkout counter for retail sales and customer returns.",
                    is_locked=False,
                    is_active=True,
                    is_deleted=False,
                    company_id=comp_id,
                    branch_id=actual_br_id,
                ))
            else:
                reg2.company_id = comp_id
                reg2.branch_id = actual_br_id
                reg2.is_active = True
                reg2.is_deleted = False

            await target_session.commit()

        print("Skipping control-plane CRM baseline seed; CRM data is tenant-owned.")

        # Seed into tenant company DBs with company awareness
        comp_db_map = {"smriti001": "COMP-001", "smriti002": "COMP-002", "smriti003": "COMP-003"}
        tenant_seed_failures = []
        for comp_db in ["smriti001", "smriti002", "smriti003"]:
            try:
                target_comp_id = comp_db_map.get(comp_db, "COMP-001")
                comp_sm = get_company_sessionmaker(comp_db)
                async with comp_sm() as cdb:
                    # Ensure target Company exists in tenant DB before seeding dependent CRM records
                    c_entry = await cdb.get(Company, target_comp_id)
                    if not c_entry:
                        cdb.add(Company(
                            id=target_comp_id,
                            name=f"Company {target_comp_id}",
                            is_active=True,
                            is_deleted=False,
                        ))
                        await cdb.flush()
                    await _seed_crm_data(cdb, target_comp_id)
            except Exception as e:
                print(f"Notice: seeding into company db {comp_db}: {e}")
                tenant_seed_failures.append(comp_db)

        if tenant_seed_failures:
            print(
                "WARNING: Tenant CRM baseline seeding was incomplete for: "
                + ", ".join(tenant_seed_failures)
            )
        else:
            print(
                "SUCCESS: Seeded control-plane users, companies, and registries, "
                "plus CRM baselines in all configured tenant databases."
            )


if __name__ == "__main__":
    asyncio.run(seed())
