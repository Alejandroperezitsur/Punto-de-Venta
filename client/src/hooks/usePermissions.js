import { useUserStore } from '../store/userStore';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../lib/rolePermissions';

export { PERMISSIONS } from '../lib/rolePermissions';

/**
 * Hook to check user permissions
 */
export const usePermissions = () => {
    const user = useUserStore(state => state.user);
    const role = user?.role;

    const hasPermission = (permission) => {
        const perms = ROLE_PERMISSIONS[role] || [];
        return perms.includes(permission);
    };

    const hasAnyPermission = (...permissions) => {
        return permissions.some(p => hasPermission(p));
    };

    const hasAllPermissions = (...permissions) => {
        return permissions.every(p => hasPermission(p));
    };

    const isAdmin = () => role === 'admin';
    const isSupervisor = () => role === 'supervisor';
    const isCajero = () => role === 'cajero';

    return {
        role,
        hasPermission,
        hasAnyPermission,
        hasAllPermissions,
        isAdmin,
        isSupervisor,
        isCajero,
        PERMISSIONS,
    };
};

export default usePermissions;
