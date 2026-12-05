'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, Briefcase, CreditCard, FileText, LayoutDashboard, LogOut, Menu, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from './primitives';

interface NavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout, wsConnected } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: NavItem[] = (() => {
    if (!user) return [];
    if (user.role === 'TPO') {
      return [
        { href: '/tpo', label: 'TPO Analytics', icon: <LayoutDashboard className="h-4 w-4" /> },
        { href: '/tpo/drives', label: 'Manage Drives', icon: <Briefcase className="h-4 w-4" /> },
        { href: '/tpo/audit', label: 'Audit & Users', icon: <ShieldCheck className="h-4 w-4" /> },
        { href: '/notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" /> }
      ];
    }
    if (user.role === 'RECRUITER') {
      return [
        { href: '/recruiter', label: 'Assigned Drives', icon: <Briefcase className="h-4 w-4" /> },
        { href: '/notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" /> }
      ];
    }
    return [
      { href: '/student', label: 'Drives', icon: <Briefcase className="h-4 w-4" /> },
      { href: '/student/applications', label: 'My Applications', icon: <FileText className="h-4 w-4" /> },
      { href: '/student/payments', label: 'Test Payment', icon: <CreditCard className="h-4 w-4" /> },
      { href: '/notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" /> }
    ];
  })();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Toggle navigation menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <Link href="/" className="flex items-center gap-2 font-bold tracking-tight text-indigo-700">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
                PT
              </span>
              <span>PlaceTrack</span>
            </Link>
            {user && (
              <span
                className={`hidden items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium sm:inline-flex ${
                  wsConnected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-slate-400'}`}
                />
                {wsConnected ? 'Live Sync' : 'Sync Idle'}
              </span>
            )}
          </div>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-3">
            {user ? (
              <>
                <div className="hidden text-right sm:block">
                  <p className="text-xs font-semibold text-slate-900">{user.fullName}</p>
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">{user.role}</p>
                </div>
                <Button variant="ghost" onClick={logout} aria-label="Sign out">
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">Sign out</span>
                </Button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link href="/login" className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
                  Log in
                </Link>
                <Link href="/signup" className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
                  Sign up
                </Link>
              </div>
            )}
          </div>
        </div>

        {mobileOpen && user && (
          <nav aria-label="Mobile navigation" className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  {item.icon}
                  {item.label}
                </Link>
              ))}
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
