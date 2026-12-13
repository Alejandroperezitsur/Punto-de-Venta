import type { ElementType } from 'react';
import {
  ShoppingCart, Package, Users, BarChart3, Settings, Wallet, Store, Tags,
  Shield, ClipboardList, Download,
} from 'lucide-react';
import { PERMISSIONS } from '../../hooks/usePermissions';

interface NavItemData {
  to: string;
  icon: ElementType;
  labelKey: string;
  shortcut?: string;
  permission: string;
}

export const MAIN_ITEMS: NavItemData[] = [
  { to: '/ventas', icon: ShoppingCart, labelKey: 'nav.sales', shortcut: '1', permission: PERMISSIONS.SALES_VIEW },
  { to: '/productos', icon: Package, labelKey: 'nav.inventory', shortcut: '2', permission: PERMISSIONS.PRODUCTS_VIEW },
  { to: '/clientes', icon: Users, labelKey: 'nav.customers', shortcut: '3', permission: PERMISSIONS.CUSTOMERS_VIEW },
  { to: '/reportes', icon: BarChart3, labelKey: 'nav.reports', shortcut: '4', permission: PERMISSIONS.REPORTS_VIEW },
  { to: '/caja', icon: Wallet, labelKey: 'nav.cash', shortcut: '5', permission: PERMISSIONS.CASH_VIEW },
];

export const SECONDARY_ITEMS: NavItemData[] = [
  { to: '/categorias', icon: Tags, labelKey: 'nav.categories', permission: PERMISSIONS.PRODUCTS_VIEW },
  { to: '/usuarios', icon: Shield, labelKey: 'nav.users', permission: PERMISSIONS.USERS_VIEW },
  { to: '/audits', icon: ClipboardList, labelKey: 'nav.audits', permission: PERMISSIONS.AUDITS_VIEW },
  { to: '/config', icon: Settings, labelKey: 'nav.settings', permission: PERMISSIONS.SETTINGS_VIEW },
  { to: '/personalizacion', icon: Store, labelKey: 'nav.customization', permission: PERMISSIONS.SETTINGS_VIEW },
  { to: '/download', icon: Download, labelKey: 'nav.download', permission: 'sales:view' },
];

