/** Matriz única de papéis e ações — fonte de verdade front/back */

export const AppRoles = [
  'platform_admin',
  'tenant_admin',
  'supervisor',
  'cashier',
  'bartender',
  'exit',
] as const;

export type AppRole = (typeof AppRoles)[number];

/** Papéis legados → novos (compatibilidade) */
export const LEGACY_ROLE_MAP: Record<string, AppRole> = {
  super_admin: 'platform_admin',
  admin: 'tenant_admin',
  operator: 'bartender',
  exit: 'exit',
  platform_admin: 'platform_admin',
  tenant_admin: 'tenant_admin',
  supervisor: 'supervisor',
  cashier: 'cashier',
  bartender: 'bartender',
};

export function normalizeRole(role: string | null | undefined): AppRole | null {
  if (!role) return null;
  return LEGACY_ROLE_MAP[role] ?? null;
}

export type Permission =
  | 'platform.manage'
  | 'tenant.manage'
  | 'team.manage'
  | 'billing.view'
  | 'events.manage'
  | 'products.manage'
  | 'reports.view'
  | 'cards.manage'
  | 'recharge.create'
  | 'pos.sell'
  | 'exit.control'
  | 'cash.open'
  | 'cash.close'
  | 'refund.approve'
  | 'terminals.manage'
  | 'integrations.manage'
  | 'fiscal.manage'
  | 'customers.manage'
  | 'audit.view';

const ALL_TENANT: Permission[] = [
  'tenant.manage',
  'team.manage',
  'billing.view',
  'events.manage',
  'products.manage',
  'reports.view',
  'cards.manage',
  'recharge.create',
  'pos.sell',
  'exit.control',
  'cash.open',
  'cash.close',
  'refund.approve',
  'terminals.manage',
  'integrations.manage',
  'fiscal.manage',
  'customers.manage',
  'audit.view',
];

export const ROLE_PERMISSIONS: Record<AppRole, Permission[]> = {
  platform_admin: ['platform.manage', 'audit.view'],
  tenant_admin: ALL_TENANT,
  supervisor: [
    'events.manage',
    'products.manage',
    'reports.view',
    'cards.manage',
    'recharge.create',
    'pos.sell',
    'exit.control',
    'cash.open',
    'cash.close',
    'refund.approve',
    'terminals.manage',
    'customers.manage',
    'audit.view',
  ],
  cashier: [
    'recharge.create',
    'cards.manage',
    'customers.manage',
    'cash.open',
    'cash.close',
  ],
  bartender: ['pos.sell', 'customers.manage'],
  exit: ['exit.control'],
};

export function can(
  role: string | null | undefined,
  permission: Permission,
  impersonating = false,
): boolean {
  const r = normalizeRole(role);
  if (!r) return false;
  if (impersonating && r === 'platform_admin') {
    return (
      permission === 'platform.manage' ||
      permission === 'audit.view' ||
      ROLE_PERMISSIONS.tenant_admin.includes(permission)
    );
  }
  return ROLE_PERMISSIONS[r].includes(permission);
}

export function homePathForRole(role: string | null | undefined): string {
  const r = normalizeRole(role);
  switch (r) {
    case 'platform_admin':
      return '/platform';
    case 'tenant_admin':
    case 'supervisor':
      return '/app';
    case 'cashier':
      return '/t/recarga';
    case 'bartender':
      return '/t/pos';
    case 'exit':
      return '/t/saida';
    default:
      return '/login';
  }
}

export type NavItem = {
  to: string;
  label: string;
  permission: Permission;
};

export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'operacao',
    label: 'Operação',
    items: [
      { to: '/app', label: 'Dashboard', permission: 'reports.view' },
      { to: '/t/pos', label: 'PDV', permission: 'pos.sell' },
      { to: '/cadastro', label: 'Clientes', permission: 'customers.manage' },
      { to: '/t/recarga', label: 'Recarga', permission: 'recharge.create' },
      { to: '/t/caixa', label: 'Caixa', permission: 'cash.open' },
      { to: '/t/saida', label: 'Saída', permission: 'exit.control' },
    ],
  },
  {
    id: 'gestao',
    label: 'Gestão',
    items: [
      { to: '/products', label: 'Cardápio', permission: 'products.manage' },
      { to: '/cards', label: 'Pulseiras', permission: 'cards.manage' },
      { to: '/reports', label: 'Relatórios', permission: 'reports.view' },
    ],
  },
  {
    id: 'casa',
    label: 'Casa',
    items: [
      { to: '/equipe', label: 'Equipe', permission: 'team.manage' },
      { to: '/pdv', label: 'Terminais', permission: 'terminals.manage' },
      { to: '/printers', label: 'Impressoras', permission: 'terminals.manage' },
      { to: '/fiscal', label: 'Emissor NFC-e', permission: 'fiscal.manage' },
      { to: '/integrations', label: 'Integrações', permission: 'integrations.manage' },
      { to: '/billing', label: 'Assinatura', permission: 'billing.view' },
      { to: '/admin', label: 'Controle da casa', permission: 'tenant.manage' },
    ],
  },
  {
    id: 'plataforma',
    label: 'Plataforma',
    items: [
      { to: '/platform', label: 'Visão geral', permission: 'platform.manage' },
      { to: '/platform/empresas', label: 'Empresas', permission: 'platform.manage' },
      { to: '/platform/leads', label: 'Leads', permission: 'platform.manage' },
      { to: '/precos', label: 'Planos', permission: 'platform.manage' },
      { to: '/platform/conta', label: 'Conta SuperAdmin', permission: 'platform.manage' },
    ],
  },
];

/** Lista plana mantida para compatibilidade */
export const NAV_BY_PERMISSION: NavItem[] = NAV_GROUPS.flatMap(
  (group) => group.items,
);
