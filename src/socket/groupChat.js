

let activeGroupMembers = new Map();  // though using here, but not using in front end
import GroupMessageModel from "../models/group.message.model.js";
import GroupModel from "../models/group.model.js";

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

            if (!text || text.trim().length === 0) {
                return res.status(400).json({
                    message: "Message cannot be empty",
                    success: false,
                });
            }
            
            let group = await GroupModel.findById(groupId);
    
            if(!group){
                return res.status(404).json({
                    message : "Request Grooup Does not exist",
                    success : false
                });
            }
            
            let isGroupMember = group.members.find(user => user.userId.toString() == senderId.toString());
    
            if(!isGroupMember){
                    return res.status(404).json({
                    message: "User Not a member in this Group",
                    success: false,
                });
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
    
            // res.status(201).json({
            //     message : "Message sent in group",
            //     success : true,
            // });
          
            io.to(room).emit("receiveGroupMessage");
            if (typeof callback === "function") {
                callback({ success: true, message: "Message sent in group"});
            }

        } catch (error) {
            console.error("Socket error:", error);
            if (typeof callback === "function") {
                callback({ success: false, error: error.message });
            }
        }
    });
}