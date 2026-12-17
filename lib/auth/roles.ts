export function getPortalPathForRole(role: string): string{
    switch (role){
        case 'ASHA':
            return '/asha';
        case 'ANM':
        case 'MPW':
        case 'CHO':
            return '/aam';
        case 'LAB_TECH':
            return '/lab';
        case 'MO':
            return '/mo';
        case 'PATIENT':
            return '/patient';
        default:
            return '/login';
    }
}