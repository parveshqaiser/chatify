
import { Server } from "socket.io";

import { initializeGroupChat } from "./groupChat.js";
import { initializePrivateChat } from "./privateChat.js";
import socketAuthentication from "../middlewares/socket.auth.middleware.js";

let onlineUsers = new Map();

const initializeSocketConnection = (httpServer)=>{
    let io = new Server(httpServer, {
        cors : {
            origin: "http://localhost:5173",
            methods: ["GET", "POST"],
        }
    });

    io.use(socketAuthentication);
    
    io.on("connection",(socket)=>{

        // user defined-event at the time of joining the app , for front end purpose
        socket.on("register",(userId)=>{
            onlineUsers.set(userId, socket.id);

            // notify all clients when user logs in & frontend
            io.emit("onlineUsers", [...onlineUsers.keys()]);
        });

        initializePrivateChat(io, socket);
        initializeGroupChat(io, socket);

        socket.on("disconnect",()=>{
          
            for (const [userId, socketId] of onlineUsers.entries()) {
                if (socketId === socket.id) {
                    onlineUsers.delete(userId);
                    break;
                }
            }
            io.emit("onlineUsers", [...onlineUsers.keys()]);
        });
    });

}

export default initializeSocketConnection;