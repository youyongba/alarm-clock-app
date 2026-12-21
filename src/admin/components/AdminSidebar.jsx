/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  LayoutDashboard,
  Users,
  Wallet,
  Radio,
  ScrollText,
  Shield,
  LogOut,
  X,
} from 'lucide-react';

export const ADMIN_NAV_ITEMS = [
  { id: 'overview', label: '系统概览', icon: LayoutDashboard },
  { id: 'users', label: '用户管理', icon: Users },
  { id: 'billing', label: '付费管理', icon: Wallet },
  { id: 'clients', label: '在线设备', icon: Radio },
  { id: 'logs', label: '审计日志', icon: ScrollText },
  { id: 'security', label: '安全设置', icon: Shield },
];

/**
 * 后台侧边导航栏（桌面固定 + 移动端抽屉）
 * @param {object} props
 * @param {string} props.activeSection
 * @param {(id: string) => void} props.onSelectSection
 * @param {object} props.admin
 * @param {() => void} props.onLogout
 * @param {boolean} props.mobileOpen
 * @param {() => void} props.onCloseMobile
 */
export default function AdminSidebar({
  activeSection,
  onSelectSection,
  admin,
  onLogout,
  mobileOpen,
  onCloseMobile,
}) {
  const renderSidebarBody = () => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64">
      <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#E74C3C] text-white text-sm font-bold shrink-0">
            A
          </span>
          <span className="text-sm font-bold text-slate-900 truncate whitespace-nowrap">
            番茄后台管理
          </span>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="关闭导航菜单"
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="后台功能导航">
        {ADMIN_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile?.();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-red-50 text-[#C0392B] font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#E74C3C]' : 'text-slate-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 space-y-3 shrink-0">
        <div className="text-xs">
          <div className="font-semibold text-slate-900">{admin?.username || 'admin'}</div>
          <div className="text-slate-500 mt-0.5">
            超级管理员 · {admin?.authSource === 'env' ? '环境变量口令' : '已初始化口令'}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 text-slate-500" />
          <span>退出登录</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* 桌面端固定侧边栏 */}
      <aside className="hidden lg:block shrink-0">{renderSidebarBody()}</aside>

      {/* 移动端抽屉 */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{renderSidebarBody()}</div>
        </div>
      )}
    </>
  );
}
