import { prisma } from "../lib/prisma.js";
import { publishIncidentCommentAdded } from "../realtime/publisher.js";
import { HttpError } from "../lib/http-error.js";

export const createComment = async(
    incidentId: string,
    userId : string,
    content : string,
    workspaceId: string,
) =>{
    const incident = await prisma.incident.findUnique({
        where:{
            id: incidentId,
            workspaceId,
        },

    });

    if(!incident){
        throw new HttpError(404, "INCIDENT_NOT_FOUND", "Issue not found");
    }

    const comment = await prisma.$transaction(async(tx)=>{
        const comment = await tx.incidentComment.create({
            data:{
                content,
                incidentId,
                userId
            },
            include:{
                user:{
                    select:{
                        id:true,
                        name:true,
                        email:true
                    },

                },
            },
        });

        await tx.incidentEvent.create({
            data:{
                type:"COMMENT_ADDED",
                message: `${comment.user.name} added a comment`,
                incidentId,
                userId

            }
        });
        return comment;
    });

    publishIncidentCommentAdded({
        workspaceId,
        incidentId,
        userId,
        commentId: comment.id,
    });

    return comment;
};

export const getIncidentComments = async(
    incidentId: string,
    workspaceId: string,
) =>{
    if (!await prisma.incident.findUnique({ where: { id: incidentId, workspaceId }, select: { id: true } })) throw new HttpError(404, "INCIDENT_NOT_FOUND", "Issue not found");
    return prisma.incidentComment.findMany({
        where:{
            incidentId,
            incident: { workspaceId },
        },
        include :{
            user:{
                select:{
                    id:true,
                    name:true,
                    email:true
                },
            },
        },
        orderBy:{
            createdAt:"asc"
        },
    });
};
