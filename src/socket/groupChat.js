

let activeGroupMembers = new Map();  // though using here, but not using in front end
import GroupMessageModel from "../models/group.message.model.js";
import GroupModel from "../models/group.model.js";
import { AppError } from "../utils/error-handler.js";

export const initializeGroupChat = (io,socket)=>{

    socket.on("group:join", ({ groupId, userId,name}) => {

        activeGroupMembers.set(userId, socket.id);
        let room = `group_${groupId}`;
        socket.join(room);
        console.log(`User ${userId} joined room ${room}`);

        socket.to(room).emit("group:memberActive", { groupId, userId,name});
        io.emit("activeMembers", [...activeGroupMembers.keys()]);

    });

    socket.on("group:leave", ({ groupId, userId}) => {
        const room = `group_${groupId}`;
        socket.leave(room);
     
        socket.to(room).emit("group:memberInactive", { groupId, userId});
        io.emit("activeMembers", [...activeGroupMembers.keys()]);
    });

    socket.on("sendGroupMessage", async(data, callback)=>{
        try {
            let {groupId, senderId, text, type, file }= data;

            console.log("*** incoming data", data);

            let room = `group_${groupId}`;

            // if (!text || text.trim().length === 0) {
            //     throw new AppError("Message cannot be empty", 400);
            // }
            
            let group = await GroupModel.findById(groupId);
    
            if(!group){
                throw new AppError("Request Group does not exist", 404);
            }
            
            let isGroupMember = group.members.find(user => user.userId.toString() == senderId.toString());
    
            if(!isGroupMember){
                throw new AppError("User is not a member of this group", 403);
            }
            
            let messageData = {
                groupId,
                senderId : senderId,
                type,
                text: text?.trim() || null,
                file: file ? {
                    url: file.url,
                    key: file.key,
                    fileName: file.fileName,
                    mimeType: file.mimeType,
                    size: file.size,
                } : null,
            };
            
            let create = await GroupMessageModel.create(messageData);
    
            group.lastMessageAt = Date.now();
    
            await group.save();
          
            io.to(room).emit("receiveGroupMessage");
            if (typeof callback === "function") {
                callback({
                    success: true,
                    statusCode: 201,
                    message: "Message sent in group",
            });
        }

        } catch (error) {
           console.error("Socket error:", error);

            if (typeof callback === "function") {
                callback({
                    success: false,
                    statusCode: error.statusCode || 500,
                    message: error.message || "Internal server error"
                });
            }
        }
    });
}