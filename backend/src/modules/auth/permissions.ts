import { StaffRole } from '@gremio-estelar/shared';

export enum Permission {
  VIEW_ADMIN_PANEL = 'VIEW_ADMIN_PANEL',
  MANAGE_USERS = 'MANAGE_USERS',
  MANAGE_ROLES = 'MANAGE_ROLES',
  MODERATE_CONTENT = 'MODERATE_CONTENT',
  REVIEW_REPORTS = 'REVIEW_REPORTS',
  APPROVE_CREATOR_REQUESTS = 'APPROVE_CREATOR_REQUESTS',
  MANAGE_NEWS = 'MANAGE_NEWS',
  CREATE_OFFICIAL_EVENTS = 'CREATE_OFFICIAL_EVENTS',
  AWARD_ACHIEVEMENTS = 'AWARD_ACHIEVEMENTS',
  ISSUE_WARNINGS = 'ISSUE_WARNINGS',
  MANAGE_ECONOMY = 'MANAGE_ECONOMY',
  MANAGE_SETTINGS = 'MANAGE_SETTINGS',
  VIEW_SYSTEM_LOGS = 'VIEW_SYSTEM_LOGS',
  VIEW_IP_DEVICES = 'VIEW_IP_DEVICES',
}

export const staffPermissions: Record<string, Permission[]> = {
  OWNER: [
    Permission.VIEW_ADMIN_PANEL,
    Permission.MANAGE_USERS,
    Permission.MANAGE_ROLES,
    Permission.MODERATE_CONTENT,
    Permission.REVIEW_REPORTS,
    Permission.APPROVE_CREATOR_REQUESTS,
    Permission.MANAGE_NEWS,
    Permission.CREATE_OFFICIAL_EVENTS,
    Permission.AWARD_ACHIEVEMENTS,
    Permission.ISSUE_WARNINGS,
    Permission.MANAGE_ECONOMY,
    Permission.MANAGE_SETTINGS,
    Permission.VIEW_SYSTEM_LOGS,
    Permission.VIEW_IP_DEVICES,
  ],
  ADMIN: [
    Permission.VIEW_ADMIN_PANEL,
    Permission.MANAGE_USERS,
    Permission.MANAGE_ROLES,
    Permission.MODERATE_CONTENT,
    Permission.REVIEW_REPORTS,
    Permission.APPROVE_CREATOR_REQUESTS,
    Permission.MANAGE_NEWS,
    Permission.CREATE_OFFICIAL_EVENTS,
    Permission.AWARD_ACHIEVEMENTS,
    Permission.ISSUE_WARNINGS,
    Permission.MANAGE_ECONOMY,
    Permission.MANAGE_SETTINGS,
    Permission.VIEW_SYSTEM_LOGS,
  ],
  STAFF: [
    Permission.VIEW_ADMIN_PANEL,
    Permission.MODERATE_CONTENT,
    Permission.REVIEW_REPORTS,
    Permission.APPROVE_CREATOR_REQUESTS,
    Permission.MANAGE_NEWS,
    Permission.CREATE_OFFICIAL_EVENTS,
    Permission.AWARD_ACHIEVEMENTS,
    Permission.ISSUE_WARNINGS,
  ],
  MOD: [
    Permission.VIEW_ADMIN_PANEL,
    Permission.MODERATE_CONTENT,
    Permission.REVIEW_REPORTS,
    Permission.APPROVE_CREATOR_REQUESTS,
    Permission.MANAGE_NEWS,
    Permission.CREATE_OFFICIAL_EVENTS,
    Permission.AWARD_ACHIEVEMENTS,
    Permission.ISSUE_WARNINGS,
  ],
  HELPER: [
    Permission.VIEW_ADMIN_PANEL,
    Permission.REVIEW_REPORTS,
  ],
  NONE: [],
};

// Aliases for backwards compatibility
staffPermissions.MODERATOR = staffPermissions.MOD;
staffPermissions.SYSADMIN = staffPermissions.OWNER;

const GOD_ROLES = ['OWNER', 'ADMIN', 'SYSADMIN'];

export const rolePermissions = staffPermissions;

export const checkPermission = (role: string, permission: Permission): boolean => {
  if (!role) return false;
  const roles = role.split(',').map(r => r.trim().toUpperCase());
  if (roles.some(r => GOD_ROLES.includes(r))) {
    return true;
  }
  return roles.some(r => staffPermissions[r]?.includes(permission));
};

export interface EnforcedMatrixColumn {
  id: string;
  label: string;
  color: string;
}

export interface EnforcedMatrixItem {
  id: string;
  name: string;
  description: string;
  allowedRoles: string[];
}

export interface EnforcedMatrixCategory {
  category: string;
  items: EnforcedMatrixItem[];
}

export const getEnforcedPermissionsMatrix = (): {
  columns: EnforcedMatrixColumn[];
  categories: EnforcedMatrixCategory[];
} => {
  const columns: EnforcedMatrixColumn[] = [
    { id: 'USER', label: 'USER', color: '#a0a0a0' },
    { id: 'ARTIST', label: 'ARTIST', color: '#a78bfa' },
    { id: 'CLIPPER', label: 'CLIPPER', color: '#fbbf24' },
    { id: 'PARTNER', label: 'PARTNER', color: '#eab308' },
    { id: 'MAID', label: 'MAID', color: '#c084fc' },
    { id: 'STREAMER', label: 'STREAMER', color: '#38bdf8' },
    { id: 'VTUBER', label: 'VTUBER', color: '#ec4899' },
    { id: 'HELPER', label: 'HELPER', color: '#34d399' },
    { id: 'MOD', label: 'MOD', color: '#fb7185' },
    { id: 'MODERATOR', label: 'MODERATOR', color: '#fb7185' },
    { id: 'STAFF', label: 'STAFF', color: '#10b981' },
    { id: 'ADMIN', label: 'ADMIN', color: '#fbbf24' },
    { id: 'OWNER', label: 'OWNER / SYSADMIN', color: '#ff0055' },
  ];

  const staffFor = (perm: Permission): string[] => {
    const allowed: string[] = [];
    for (const r of ['HELPER', 'MOD', 'MODERATOR', 'STAFF', 'ADMIN', 'OWNER']) {
      if (checkPermission(r, perm)) allowed.push(r);
    }
    return allowed;
  };

  const categories: EnforcedMatrixCategory[] = [
    {
      category: 'Panel y Seguridad',
      items: [
        {
          id: Permission.VIEW_ADMIN_PANEL,
          name: 'Acceder al Panel',
          description: 'Entrar a /admin y ver estadísticas básicas del panel.',
          allowedRoles: staffFor(Permission.VIEW_ADMIN_PANEL),
        },
        {
          id: Permission.REVIEW_REPORTS,
          name: 'Revisar Reportes',
          description: 'Ver y resolver reportes de usuarios en /admin/reports.',
          allowedRoles: staffFor(Permission.REVIEW_REPORTS),
        },
        {
          id: Permission.VIEW_SYSTEM_LOGS,
          name: 'Ver Logs de Auditoría',
          description: 'Consultar el registro histórico de acciones administrativas.',
          allowedRoles: staffFor(Permission.VIEW_SYSTEM_LOGS),
        },
        {
          id: Permission.VIEW_IP_DEVICES,
          name: 'Ver IP / Dispositivos',
          description: 'Reservado a rangos máximos (OWNER / SYSADMIN / ADMIN con God Mode).',
          allowedRoles: staffFor(Permission.VIEW_IP_DEVICES),
        },
      ],
    },
    {
      category: 'Moderación de Comunidad',
      items: [
        {
          id: Permission.MODERATE_CONTENT,
          name: 'Moderar Publicaciones y Comentarios',
          description: 'Ocultar, fijar, restaurar y eliminar posts, comentarios y mensajes de chat.',
          allowedRoles: staffFor(Permission.MODERATE_CONTENT),
        },
        {
          id: Permission.ISSUE_WARNINGS,
          name: 'Emitir Advertencias',
          description: 'Usar /warnings para advertir o sancionar miembros (no staff).',
          allowedRoles: staffFor(Permission.ISSUE_WARNINGS),
        },
        {
          id: Permission.APPROVE_CREATOR_REQUESTS,
          name: 'Aprobar Solicitudes de Creadores',
          description: 'Revisar postulaciones de VTuber, Streamer, Artist, Clipper y Mascotas.',
          allowedRoles: staffFor(Permission.APPROVE_CREATOR_REQUESTS),
        },
        {
          id: 'APPROVE_STAFF_REQUESTS',
          name: 'Aprobar Solicitudes de Staff / Admin',
          description: 'Ver y resolver postulaciones de ADMIN, MODERATOR, STAFF o HELPER (nunca propia).',
          allowedRoles: ['ADMIN', 'OWNER'],
        },
      ],
    },
    {
      category: 'Contenido, Gremios y Eventos',
      items: [
        {
          id: Permission.MANAGE_NEWS,
          name: 'Gestionar Noticias',
          description: 'Crear, editar, publicar y eliminar noticias y ver borradores.',
          allowedRoles: staffFor(Permission.MANAGE_NEWS),
        },
        {
          id: Permission.CREATE_OFFICIAL_EVENTS,
          name: 'Crear Eventos y Gremios',
          description: 'Crear eventos comunitarios y fundar gremios.',
          allowedRoles: ['MAID', 'STREAMER', 'VTUBER', 'MOD', 'MODERATOR', 'STAFF', 'ADMIN', 'OWNER'],
        },
        {
          id: Permission.AWARD_ACHIEVEMENTS,
          name: 'Otorgar Logros Manuales',
          description: 'Asignar logros manualmente a miembros desde /admin/badges.',
          allowedRoles: staffFor(Permission.AWARD_ACHIEVEMENTS),
        },
        {
          id: 'CREATOR_CODES',
          name: 'Códigos de Creador',
          description: 'Acceder al panel de código de creador y solicitar retiros.',
          allowedRoles: ['ARTIST', 'CLIPPER', 'PARTNER', 'MAID', 'STREAMER', 'VTUBER', 'MOD', 'MODERATOR', 'STAFF', 'ADMIN', 'OWNER'],
        },
      ],
    },
    {
      category: 'Administración Total',
      items: [
        {
          id: Permission.MANAGE_USERS,
          name: 'Gestionar Usuarios y Directorios',
          description: 'Editar o eliminar cuentas, VTubers, Streamers, Eventos y Gremios.',
          allowedRoles: staffFor(Permission.MANAGE_USERS),
        },
        {
          id: Permission.MANAGE_ROLES,
          name: 'Gestionar Roles y Códigos',
          description: 'Asignar roles y generar o revocar códigos de invitación.',
          allowedRoles: staffFor(Permission.MANAGE_ROLES),
        },
        {
          id: Permission.MANAGE_ECONOMY,
          name: 'Economía, Planes y Finanzas',
          description: 'Otorgar/revocar planes, Stardust admin, stickers y pagos a creadores.',
          allowedRoles: staffFor(Permission.MANAGE_ECONOMY),
        },
        {
          id: Permission.MANAGE_SETTINGS,
          name: 'Configuración Global',
          description: 'Editar ajustes del sitio, seeds de logros/tienda y contenido del café.',
          allowedRoles: staffFor(Permission.MANAGE_SETTINGS),
        },
      ],
    },
    {
      category: 'Acceso Base',
      items: [
        {
          id: 'PUBLIC_PARTICIPATION',
          name: 'Publicar, Comentar y Chatear',
          description: 'Crear publicaciones, comentar, unirse a gremios y usar DMs.',
          allowedRoles: columns.map(c => c.id),
        },
      ],
    },
  ];

  return { columns, categories };
};
