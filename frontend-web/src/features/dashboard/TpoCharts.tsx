'use client';

import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import type { DailyMetric, DashboardSummary } from '@/types/api';
import { Card } from '@/components/ui/primitives';

export function TpoCharts({
  summary,
  daily
}: {
  summary: DashboardSummary;
  daily: DailyMetric[];
}) {
  const statusData = Object.entries(summary.statusCounts).map(([status, count]) => ({
    status: status.replace(/_/g, ' '),
    count
  }));

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <h2 className="text-base font-semibold text-slate-900">Applications by Status</h2>
        <div className="mt-4 h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={statusData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="status" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="count" fill="#4f46e5" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card>
        <h2 className="text-base font-semibold text-slate-900">Daily Drives &amp; Applications</h2>
        <div className="mt-4 h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={daily}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="drivesCreated" name="Drives Created" stroke="#059669" strokeWidth={2} />
              <Line type="monotone" dataKey="applicationsSubmitted" name="Applications" stroke="#4f46e5" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
