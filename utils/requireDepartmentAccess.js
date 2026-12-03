import Department from "../Models/Department.js";
import User from "../Models/User.js";

const ACTIVE_DEPARTMENT_STATUS = "active";

const defaultFindDepartment = (id) => Department.findById(id).select("_id fullName status receiving").lean();
const defaultFindUserRole = async (id) => (await User.findById(id).select("role").lean())?.role;

const deny = (res) => res.status(403).json({ success: false, message: "Нет доступа" });

/**
 * После checkAuth: пропускает активного сотрудника цеха (кладёт его в req.department),
 * а при allowSuperAdmin — ещё и суперадмина CRM. Франчайзи (тоже userType "user") не пропускает:
 * он не должен сам менять свои лимиты бутылей.
 */
export function createRequireDepartmentAccess({
    allowSuperAdmin = false,
    findDepartment = defaultFindDepartment,
    findUserRole = defaultFindUserRole,
} = {}) {
    return async (req, res, next) => {
        try {
            if (req.userType === "department") {
                const department = await findDepartment(req.userId);
                if (department?.status !== ACTIVE_DEPARTMENT_STATUS) return deny(res);
                req.department = department;
                return next();
            }
            if (allowSuperAdmin && req.userType === "user" && (await findUserRole(req.userId)) === "superAdmin") {
                return next();
            }
            return deny(res);
        } catch (error) {
            console.error("[requireDepartmentAccess]", error?.message || error);
            return res.status(500).json({ success: false, message: "Внутренняя ошибка сервера" });
        }
    };
}

export const requireDepartment = createRequireDepartmentAccess();
export const requireDepartmentOrSuperAdmin = createRequireDepartmentAccess({ allowSuperAdmin: true });
