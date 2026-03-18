import type { Access, AccessArgs } from "payload";

type Role = "admin" | "editor";

type UserWithRole = {
  role?: Role;
};

const hasRole = (args: AccessArgs, acceptedRoles: Role[]) => {
  const user = args.req.user as UserWithRole | undefined;
  return Boolean(user && user.role && acceptedRoles.includes(user.role));
};

export const isAdmin: Access = (args) => hasRole(args, ["admin"]);

export const isEditorOrAdmin: Access = (args) =>
  hasRole(args, ["admin", "editor"]);

export const publishedOnlyOrPrivileged: Access = (args) => {
  if (hasRole(args, ["admin", "editor"])) {
    return true;
  }

  return {
    or: [
      {
        status: {
          equals: "published",
        },
      },
      {
        status: {
          equals: "under-construction",
        },
      },
    ],
  };
};
