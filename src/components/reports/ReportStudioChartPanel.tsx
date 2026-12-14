/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.33
 * Created      : 2026-07-10
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: MOD-11 Studio Chart Renderer
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React from "react";
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis,
  Tooltip as RechartsTooltip, CartesianGrid, LineChart, Line,
} from "recharts";

export const ReportStudioChartPanel: React.FC<{ activeStudio: string }> = ({ activeStudio }) => (
                <div className="bg-theme-surface-1 border border-theme-border rounded-xl p-4 shadow-xs">
                  <div className="flex items-center justify-between mb-3 border-b border-theme-divider pb-2.5">
                    <div>
                      <h4 className="text-xs font-bold text-theme-body uppercase tracking-wider font-mono">
                        Dynamic Visualization Panel
                      </h4>
                      <p className="text-[10px] text-theme-muted font-mono">
                        Interactive plotting using active dataset models
                      </p>
                    </div>
                    <span className="text-[9px] bg-theme-surface-2 px-2 py-0.5 rounded border border-theme-border font-mono text-theme-muted font-bold">
                      SVG RENDERING
                    </span>
                  </div>

                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      {activeStudio === "sales_studio" ? (
                        <AreaChart data={[
                          { name: "09:00", sales: 12000, margin: 8640 },
                          { name: "11:00", sales: 24000, margin: 17280 },
                          { name: "13:00", sales: 48000, margin: 34560 },
                          { name: "15:00", sales: 36000, margin: 25920 },
                          { name: "17:00", sales: 52000, margin: 37440 },
                          { name: "19:00", sales: 74000, margin: 53280 },
                          { name: "21:00", sales: 45000, margin: 32400 }
                        ]}>
                          <defs>
                            <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="var(--c-theme-primary)" stopOpacity={0.2}/>
                              <stop offset="95%" stopColor="var(--c-theme-primary)" stopOpacity={0}/>
                            </linearGradient>
                            <linearGradient id="colorMargin" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="var(--c-theme-chart-green)" stopOpacity={0.2}/>
                              <stop offset="95%" stopColor="var(--c-theme-chart-green)" stopOpacity={0}/>
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--c-theme-divider)" opacity={0.6} />
                          <XAxis dataKey="name" stroke="var(--c-theme-chart-axis)" fontSize={11} tickLine={false} />
                          <YAxis stroke="var(--c-theme-chart-axis)" fontSize={11} tickLine={false} />
                          <RechartsTooltip contentStyle={{ backgroundColor: "var(--c-theme-surface-1)", borderColor: "var(--c-theme-border)", borderRadius: "8px", boxShadow: "0 2px 8px rgba(0,0,0,0.08)" }} />
                          <Area type="monotone" dataKey="sales" name="Gross Sales (INR)" stroke="var(--c-theme-primary)" strokeWidth={2} fillOpacity={1} fill="url(#colorSales)" />
                          <Area type="monotone" dataKey="margin" name="Est. Net Margin (INR)" stroke="var(--c-theme-chart-green)" strokeWidth={2} fillOpacity={1} fill="url(#colorMargin)" />
                        </AreaChart>
                      ) : activeStudio === "purchase_studio" ? (
                        <BarChart data={[
                          { supplier: "Apex Traders", ordered: 450000, received: 410000 },
                          { supplier: "Vardhman Corp", ordered: 240000, received: 240000 },
                          { supplier: "Global Footwear", ordered: 180000, received: 150000 },
                          { supplier: "Modern Foods", ordered: 320000, received: 320000 },
                          { supplier: "Unilever Ind", ordered: 500000, received: 480000 }
                        ]}>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--c-theme-divider)" opacity={0.6} />
                          <XAxis dataKey="supplier" stroke="var(--c-theme-chart-axis)" fontSize={10} tickLine={false} />
                          <YAxis stroke="var(--c-theme-chart-axis)" fontSize={10} tickLine={false} />
                          <RechartsTooltip contentStyle={{ backgroundColor: "var(--c-theme-surface-1)", borderColor: "var(--c-theme-border)", borderRadius: "8px", boxShadow: "0 2px 8px rgba(0,0,0,0.08)" }} />
                          <Bar dataKey="ordered" name="Procured Order Value" fill="var(--c-theme-primary)" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="received" name="Actual GRN Settled" fill="var(--c-theme-chart-amber)" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      ) : (
                        <LineChart data={[
                          { label: "Mon", count: 400 },
                          { label: "Tue", count: 480 },
                          { label: "Wed", count: 420 },
                          { label: "Thu", count: 590 },
                          { label: "Fri", count: 680 },
                          { label: "Sat", count: 950 },
                          { label: "Sun", count: 890 }
                        ]}>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--c-theme-divider)" opacity={0.6} />
                          <XAxis dataKey="label" stroke="var(--c-theme-chart-axis)" fontSize={11} />
                          <YAxis stroke="var(--c-theme-chart-axis)" fontSize={11} />
                          <RechartsTooltip contentStyle={{ backgroundColor: "var(--c-theme-surface-1)", borderColor: "var(--c-theme-border)", borderRadius: "8px", boxShadow: "0 2px 8px rgba(0,0,0,0.08)" }} />
                          <Line type="monotone" dataKey="count" stroke="var(--c-theme-chart-indigo)" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                        </LineChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                </div>
);
