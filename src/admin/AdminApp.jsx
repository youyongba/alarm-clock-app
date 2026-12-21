/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Menu, ArrowLeft } from 'lucide-react';
import {
  subscribeAdminAuth,
  fetchAdminAuthStatus,
  fetchAdminOverview,
  fetchAdminUsers,
  fetchAdminClients,
  fetchAdminLogs,
  fetchAdminBillingOverview,
  logoutAdmin,
} from '@/services/admin.js';
import AdminLoginView from './components/AdminLoginView.jsx';
import AdminSidebar, { ADMIN_NAV_ITEMS } from './components/AdminSidebar.jsx';
import AdminOverviewPanel from './components/AdminOverviewPanel.jsx';
import AdminUsersPanel from './components/AdminUsersPanel.jsx';
import AdminBillingPanel from './components/AdminBillingPanel.jsx';
import AdminClientsPanel from './components/AdminClientsPanel.jsx';
import AdminLogsPanel from './components/AdminLogsPanel.jsx';
import AdminSecurityPanel from './components/AdminSecurityPanel.jsx';

/**
 * 后台管理主应用容器
 * - 未登录时呈现 AdminLoginView（支持首次初始化密码与常规 admin 登录）
 * - 登录后呈现侧边栏 + 顶部面包屑导航 + 业务管理工作区
 * @param {object} props
 * @param {() => void} [props.onBackToWeb]
 */
export default function AdminApp({ onBackToWeb }) {
  const [admin, setAdmin] = useState(null);
  const [token, setToken] = useState(null);
  const [authStatus, setAuthStatus] = useState(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);

  const [activeSection, setActiveSection] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [billingOverview, setBillingOverview] = useState(null);
  const [clients, setClients] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loadingData, setLoadingData] = useState(false);

  const loadAuthStatus = useCallback(async () => {
    setIsLoadingStatus(true);
    const res = await fetchAdminAuthStatus();
    if (res.ok) {
      setAuthStatus(res);
    }
    setIsLoadingStatus(false);
  }, []);

  useEffect(() => {
    loadAuthStatus();
    const unsub = subscribeAdminAuth((nextAdmin, nextToken) => {
      setAdmin(nextAdmin);
      setToken(nextToken);
    });
    return unsub;
  }, [loadAuthStatus]);

  const loadSectionData = useCallback(async () => {
    if (!token) return;
    setLoadingData(true);
    try {
      if (activeSection === 'overview') {
        const res = await fetchAdminOverview();
        if (res.ok) setOverview(res);
      } else if (activeSection === 'users') {
        const res = await fetchAdminUsers();
        if (res.ok) setUsers(res.users || []);
      } else if (activeSection === 'billing') {
        const [billRes, usersRes] = await Promise.all([
          fetchAdminBillingOverview(),
          fetchAdminUsers(),
        ]);
        if (billRes.ok) setBillingOverview(billRes);
        if (usersRes.ok) setUsers(usersRes.users || []);
      } else if (activeSection === 'clients') {
        const res = await fetchAdminClients();
        if (res.ok) setClients(res.clients || []);
      } else if (activeSection === 'logs') {
        const res = await fetchAdminLogs();
        if (res.ok) setLogs(res.logs || []);
      }
    } finally {
      setLoadingData(false);
    }
  }, [token, activeSection]);

  useEffect(() => {
    if (!token) return;
    loadSectionData();
    const timer = setInterval(loadSectionData, 5000);
    return () => clearInterval(timer);
  }, [token, loadSectionData]);

  const handleLogout = async () => {
    await logoutAdmin();
    setActiveSection('overview');
    await loadAuthStatus();
  };

  if (!token || !admin) {
    return (
      <AdminLoginView
        authStatus={authStatus}
        isLoadingStatus={isLoadingStatus}
        onRefreshStatus={loadAuthStatus}
        onBackToWeb={onBackToWeb}
      />
    );
  }

  const currentNav = ADMIN_NAV_ITEMS.find((item) => item.id === activeSection) || ADMIN_NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <AdminSidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        admin={admin}
        onLogout={handleLogout}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* 顶部面包屑与快捷操作 */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开导航菜单"
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav className="flex items-center gap-2 text-sm min-w-0" aria-label="当前位置">
              <span className="text-slate-500 whitespace-nowrap">后台管理</span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">{currentNav.label}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (onBackToWeb) onBackToWeb();
                else window.location.href = '/web';
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-slate-500" />
              <span>返回 Web 控制台</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          {activeSection === 'overview' && (
            <AdminOverviewPanel
              overview={overview}
              loading={loadingData}
              onRefresh={loadSectionData}
              onNavigate={setActiveSection}
            />
          )}

          {activeSection === 'users' && (
            <AdminUsersPanel users={users} loading={loadingData} onRefresh={loadSectionData} />
          )}

          {activeSection === 'billing' && (
            <AdminBillingPanel
              billingOverview={billingOverview}
              users={users}
              loading={loadingData}
              onRefresh={loadSectionData}
            />
          )}

          {activeSection === 'clients' && (
            <AdminClientsPanel clients={clients} loading={loadingData} onRefresh={loadSectionData} />
          )}

          {activeSection === 'logs' && <AdminLogsPanel logs={logs} onRefresh={loadSectionData} />}

          {activeSection === 'security' && <AdminSecurityPanel admin={admin} />}
        </main>
      </div>
    </div>
  );
}
