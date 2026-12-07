

let activeGroupMembers = new Map();  // though using here, but not using in front end
import GroupMessageModel from "../models/group.message.model.js";
import GroupModel from "../models/group.model.js";
import { AppError } from "../utils/error-handler.js";

export const initializeGroupChat = (io,socket)=>{

    socket.on("group:join", ({ groupId, userId,name}) => {

        activeGroupMembers.set(userId, socket.id);
        let room = `group_${groupId}`;
        socket.join(room);
        // console.log(`User ${userId} joined room ${room}`);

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
            let {groupId, text, type, file, isEdit, messageId}= data;
            let loggedInUserId = socket.data.user.id;
            let room = `group_${groupId}`;

            if(isEdit){
                let group = await GroupModel.findById(groupId);

                if(!group){
                    throw new AppError("Request Group does not exist", 404);
                }

                let groupMesage = await GroupMessageModel.findById(messageId);

                if(!groupMesage){
                    throw new AppError("Message Id in group does not exist", 404);
                }

                if(groupMesage.senderId.toString() !== loggedInUserId.toString()){
                    throw new AppError("You are not allowed to edit others message", 403);
                }

                groupMesage.text = text;
                await groupMesage.save();

            }else {
                let group = await GroupModel.findById(groupId);
    
                if(!group){
                    throw new AppError("Request Group does not exist", 404);
                }
                
                let isGroupMember = group.members.find(user => user.userId.toString() == loggedInUserId.toString());
        
                if(!isGroupMember){
                    throw new AppError("User is not a member of this group", 403);
                }
                
                let messageData = {
                    groupId,
                    senderId : loggedInUserId,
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
            }
          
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