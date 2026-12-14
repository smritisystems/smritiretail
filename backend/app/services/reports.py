"""
Project      : SMRITI Retail OS
Repository   : SMRITIRetailNX
Organization : AITDL NETWORKS

Founders

* Pushpa Devi Jawahar Mallah — Founder & Chairperson
* Jawahar Ramkripal Mallah  — Founder, CEO & Chief Software Architect
* Websites: aitdl.com | erpnbook.com | smritibooks.com

* Version    : 3.23.0
* Created    : 2026-07-11
* Modified   : 2026-12-14
* Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
* License    : Proprietary Commercial Software
"""

from .reports_builder_query import ReportsBuilderQueryMixin
from .reports_core import ReportsCoreMixin
from .reports_envelope import ReportsEnvelopeMixin
from .reports_export_adapters import ReportsExportAdaptersMixin
from .reports_sales_analytics import ReportsSalesAnalyticsMixin
from .reports_sales_orders_detail import ReportsSalesOrdersDetailMixin
from .reports_sales_orders_summary import ReportsSalesOrdersSummaryMixin
from .reports_tax_gst import ReportsTaxGstMixin


class ReportsService(
    ReportsCoreMixin,
    ReportsSalesAnalyticsMixin,
    ReportsTaxGstMixin,
    ReportsExportAdaptersMixin,
    ReportsSalesOrdersSummaryMixin,
    ReportsSalesOrdersDetailMixin,
    ReportsEnvelopeMixin,
    ReportsBuilderQueryMixin,
):
    """Canonical reporting service facade composing domain query & export mixins."""
