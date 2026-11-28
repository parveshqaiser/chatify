
import { handleAddMessage, handleEditMesage } from "../helpers/message.helper.js"; // for 1-1 users

export const initializePrivateChat = (io, socket)=>{
     socket.on("joinChat",({current, target})=>{
            let room = [current,target].sort().join("_");
            socket.join(room);
        });

        socket.on("typing:start", ({ current, target }) => {
            const room = [current, target].sort().join("_");
            socket.to(room).emit("typing:start", {
                userId: current
            });
        });

        socket.on("typing:stop", ({ current, target }) => {
            const room = [current, target].sort().join("_");
            socket.to(room).emit("typing:stop", {
                userId: current
            });
        });

        socket.on("sendMessage",async(data, callback)=>{

            try {

                let {current, target, text, type , file, messageId, isEdit} = data;
                // console.log("data in socket ************ ", data);
                let room = [current,target].sort().join("_"); 
                // console.log(room, "rommmm");

                let result;

                if(isEdit){
                    result=  handleEditMesage({
                        senderId: current,
                        receiverId: target,
                        text,
                        messageId
                    })
                }else{
                    result = await handleAddMessage({
                        senderId: current,
                        receiverId: target,
                        text: text,
                        type: type,
                        file: file,
                    });
                }
               
                io.to(room).emit("receiveMessage") // in front end, called refetching method
                if (typeof callback === "function") {
                    callback({ success: true, message: result.message });
                }
            } catch (error) {
                console.error("Socket error:", error);
                if (typeof callback === "function") {
                    callback({ success: false, error: error.message });
                }
            }
        });
}