import { prisma } from "../lib/prisma.js";

export const getAllUser = async (workspaceId: string) =>{
    const members = await prisma.workspaceMember.findMany({ where: { workspaceId }, include: { user: {
        select:{
            id:true,
            name:true,
            email:true,
            role:true,
            createdAt:true
        },
    } }, orderBy: { createdAt: "asc" } });
    return members.map(({ user, role }) => ({ ...user, role }));
};


export const getUserById = async (id:string, workspaceId: string) =>{
    const member = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: id } }, include: { user: {
        select:{
            id:true,
            name:true,
            email:true,
            role:true,
            createdAt:true
        },
    } } });
    return member ? { ...member.user, role: member.role } : null;
};
