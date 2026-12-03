/* Access mode for the frontend demo.
 *
 * ROLES_ENFORCED = false: there is a single role, Super Admin, who can do
 * everything (every capability, branch, port and warehouse, no approval
 * ceiling, no maker-checker blocks). Only Super Admin accounts can sign in.
 *
 * The full role catalogue (data/roles.json, Admin → Roles) is kept as the
 * reference design for the backend, which will enforce roles later. Set this
 * to true to bring per-role enforcement back in the frontend. */
export const ROLES_ENFORCED = false

/** The one role that can sign in while roles are not enforced. */
export const SOLE_ROLE_ID = "super_admin"

/** Can this account sign in under the current access mode? */
export const canSignIn = (roleId: string) => ROLES_ENFORCED || roleId === SOLE_ROLE_ID
