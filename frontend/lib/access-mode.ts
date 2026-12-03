/* Access mode for the frontend demo.
 *
 * ROLES_ENFORCED = false: roles don't restrict anything. Every office (internal)
 * account can sign in with every capability, branch, port and warehouse, no
 * approval ceiling and no maker-checker blocks. What each person may do is then
 * narrowed page by page by the administrator (Administration → Permissions);
 * Super Admins always keep full access. Portal accounts can't sign in here.
 *
 * The full role catalogue (data/roles.json, Admin → Roles) is kept as the
 * reference design for the backend, which will enforce roles later. Set this
 * to true to bring per-role enforcement back in the frontend. */
export const ROLES_ENFORCED = false

/** The administrator role: always full access. */
export const SOLE_ROLE_ID = "super_admin"

/** Can this account sign in under the current access mode? */
export const canSignIn = (roleId: string) => ROLES_ENFORCED || roleId === SOLE_ROLE_ID || !roleId.startsWith("portal_")
