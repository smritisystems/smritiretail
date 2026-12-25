/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.0
 * Created      : 2026-07-10
 * Modified     : 2026-10-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 */

import React, { useState } from "react";
import { Layers, ShieldAlert } from "lucide-react";
import { LedgerScreen } from "./global/ledger/LedgerScreen.tsx";
import { stockLedgerConfig } from "./global/ledger/configs/stockLedger.config.tsx";
import { StockReconciliationAuditModal } from "./inventory/StockReconciliationAuditModal.tsx";
import { PageHeader } from "./ui/index.ts";

interface StockLedgerTabProps {
  currentUser?: { role: string; name: string } | null;
}

export const StockLedgerTab: React.FC<StockLedgerTabProps> = () => {
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);

  return (
    <div className="relative w-full h-full flex flex-col">
      <PageHeader
        compact
        icon={<Layers className="w-4 h-4" />}
        title="Stock Movement Ledger"
        subtitle="Authoritative Physical & Transaction Audit Trail"
        primaryAction={{
          label: "Reconciliation Audit & Diagnostics",
          icon: <ShieldAlert className="w-3.5 h-3.5" />,
          onClick: () => setIsAuditModalOpen(true),
        }}
      />

      <div className="flex-1 overflow-hidden">
        <LedgerScreen config={stockLedgerConfig} />
      </div>

      <StockReconciliationAuditModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
      />
    </div>
  );
};

